import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const fromMock = vi.hoisted(() => vi.fn());

vi.mock("@/lib/supabase/server", () => ({
  createServiceClient: () => ({
    from: fromMock,
  }),
}));

vi.mock("@/lib/wind-validation", () => ({
  validWindForecast: (payload: unknown) => Array.isArray(payload) && payload.length > 0,
}));

function hourly() {
  return [
    {
      time: "2026-10-21T12:00",
      windSpeedKts: 18,
      windDirectionDeg: 90,
      gustSpeedKts: 20,
    },
  ];
}

function mockInResolved(
  rows: Array<{ spot_id: string; payload: unknown; fetched_at: string; expires_at: string }>,
) {
  fromMock.mockReturnValue({
    select: () => ({
      in: (_col: string, ids: string[]) => {
        const data = rows.filter((r) => ids.includes(r.spot_id));
        return Promise.resolve({ data, error: null });
      },
    }),
  });
}

describe("readWindForecastsForServe chunking", () => {
  beforeEach(() => {
    vi.resetModules();
    fromMock.mockReset();
    vi.useRealTimers();
  });

  afterEach(async () => {
    vi.useRealTimers();
    const mod = await import("./wind-cache");
    mod.resetWindCacheBackoffForTests();
  });

  it("splits large id lists into chunks of ~50 and merges hits", async () => {
    const ids = Array.from({ length: 120 }, (_, i) => `spot-${i}`);
    const now = Date.now();
    const rows = ids.map((spot_id) => ({
      spot_id,
      payload: hourly(),
      fetched_at: new Date(now).toISOString(),
      expires_at: new Date(now + 3_600_000).toISOString(),
    }));
    mockInResolved(rows);

    const mod = await import("./wind-cache");
    mod.resetWindCacheBackoffForTests();

    const inCalls: string[][] = [];
    fromMock.mockReturnValue({
      select: () => ({
        in: (_col: string, chunkIds: string[]) => {
          inCalls.push([...chunkIds]);
          const data = rows.filter((r) => chunkIds.includes(r.spot_id));
          return Promise.resolve({ data, error: null });
        },
      }),
    });

    const result = await mod.readWindForecastsForServe(ids);
    expect(inCalls.length).toBeGreaterThan(1);
    expect(inCalls.every((c) => c.length <= mod.SERVE_READ_CHUNK_SIZE)).toBe(
      true,
    );
    expect(result.forecasts.size).toBe(120);
    expect(result.incomplete).toBeFalsy();
  });

  it("does not trip instance backoff on chunk timeout", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-10-21T12:00:00Z"));
    const ids = Array.from({ length: 60 }, (_, i) => `spot-${i}`);
    fromMock.mockReturnValue({
      select: () => ({
        in: () =>
          new Promise(() => {
            /* never resolves — hits serve_read_timeout */
          }),
      }),
    });

    const mod = await import("./wind-cache");
    mod.resetWindCacheBackoffForTests();

    const pending = mod.readWindForecastsForServe(ids);
    await vi.advanceTimersByTimeAsync(mod.WIND_DB_TIMEOUT_MS + 50);
    const result = await pending;
    expect(result.forecasts.size).toBe(0);
    expect(result.incomplete).toBe(true);
    expect(mod.isWindCacheInBackoff()).toBe(false);
    vi.useRealTimers();
  });

  it("still backs off on hard Supabase errors", async () => {
    fromMock.mockReturnValue({
      select: () => ({
        in: () =>
          Promise.resolve({
            data: null,
            error: { message: "too many connections" },
          }),
      }),
    });

    const mod = await import("./wind-cache");
    mod.resetWindCacheBackoffForTests();

    await mod.readWindForecastsForServe(["a", "b"]);
    expect(mod.isWindCacheInBackoff()).toBe(true);
  });

  it("returns partial results when later chunks time out", async () => {
    vi.useFakeTimers();
    const now = new Date("2026-10-21T12:00:00Z");
    vi.setSystemTime(now);
    const ids = Array.from({ length: 100 }, (_, i) => `spot-${i}`);
    let call = 0;

    fromMock.mockReturnValue({
      select: () => ({
        in: (_col: string, chunkIds: string[]) => {
          call += 1;
          if (call === 1) {
            const data = chunkIds.map((spot_id) => ({
              spot_id,
              payload: hourly(),
              fetched_at: now.toISOString(),
              expires_at: new Date(now.getTime() + 3_600_000).toISOString(),
            }));
            return Promise.resolve({ data, error: null });
          }
          return new Promise(() => {
            /* hang */
          });
        },
      }),
    });

    const mod = await import("./wind-cache");
    mod.resetWindCacheBackoffForTests();

    const pending = mod.readWindForecastsForServe(ids);
    await vi.advanceTimersByTimeAsync(mod.WIND_DB_TIMEOUT_MS + 50);
    const result = await pending;
    expect(result.forecasts.size).toBeGreaterThan(0);
    expect(result.forecasts.size).toBeLessThan(ids.length);
    expect(result.incomplete).toBe(true);
    expect(mod.isWindCacheInBackoff()).toBe(false);
    vi.useRealTimers();
  });
});
