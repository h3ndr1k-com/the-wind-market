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

function hourly(n = 1) {
  return Array.from({ length: n }, (_, i) => ({
    time: `2026-10-21T${String(12 + (i % 10)).padStart(2, "0")}:00`,
    windSpeedKts: 18,
    windDirectionDeg: 90,
    gustSpeedKts: 20,
  }));
}

/** Builder that supports `.in().abortSignal()` then await (supabase-js shape). */
function thenableResult(
  result: Promise<{ data: unknown; error: unknown }>,
  onAbort?: (signal: AbortSignal) => void,
) {
  const abortError = () => {
    const err = new Error("This operation was aborted");
    err.name = "AbortError";
    return err;
  };

  const withSignal = (signal: AbortSignal) => {
    onAbort?.(signal);
    const aborted = new Promise<never>((_, reject) => {
      if (signal.aborted) {
        reject(abortError());
        return;
      }
      signal.addEventListener(
        "abort",
        () => {
          reject(abortError());
        },
        { once: true },
      );
    });
    const raced = Promise.race([result, aborted]);
    return {
      abortSignal: withSignal,
      then(
        onfulfilled?: (v: { data: unknown; error: unknown }) => unknown,
        onrejected?: (e: unknown) => unknown,
      ) {
        return raced.then(onfulfilled, onrejected);
      },
    };
  };

  return {
    abortSignal: withSignal,
    then(
      onfulfilled?: (v: { data: unknown; error: unknown }) => unknown,
      onrejected?: (e: unknown) => unknown,
    ) {
      return result.then(onfulfilled, onrejected);
    },
  };
}

function mockInResolved(
  rows: Array<{ spot_id: string; payload: unknown; fetched_at: string; expires_at: string }>,
) {
  fromMock.mockReturnValue({
    select: () => ({
      in: (_col: string, ids: string[]) => {
        const data = rows.filter((r) => ids.includes(r.spot_id));
        return thenableResult(Promise.resolve({ data, error: null }));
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
    const abortSignals: AbortSignal[] = [];
    fromMock.mockReturnValue({
      select: () => ({
        in: (_col: string, chunkIds: string[]) => {
          inCalls.push([...chunkIds]);
          const data = rows.filter((r) => chunkIds.includes(r.spot_id));
          return thenableResult(Promise.resolve({ data, error: null }), (s) => {
            abortSignals.push(s);
          });
        },
      }),
    });

    const result = await mod.readWindForecastsForServe(ids);
    expect(inCalls.length).toBeGreaterThan(1);
    expect(inCalls.every((c) => c.length <= mod.SERVE_READ_CHUNK_SIZE)).toBe(
      true,
    );
    expect(abortSignals.length).toBe(inCalls.length);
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
          thenableResult(
            new Promise(() => {
              /* never resolves — AbortSignal.timeout rejects */
            }),
          ),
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
          thenableResult(
            Promise.resolve({
              data: null,
              error: { message: "too many connections" },
            }),
          ),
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
            return thenableResult(Promise.resolve({ data, error: null }));
          }
          return thenableResult(
            new Promise(() => {
              /* hang until abort */
            }),
          );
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

  it("honors warm chunk size / budget options and trims payload hours", async () => {
    const ids = Array.from({ length: 25 }, (_, i) => `spot-${i}`);
    const now = Date.now();
    const inCalls: string[][] = [];
    fromMock.mockReturnValue({
      select: () => ({
        in: (_col: string, chunkIds: string[]) => {
          inCalls.push([...chunkIds]);
          const data = chunkIds.map((spot_id) => ({
            spot_id,
            payload: hourly(300),
            fetched_at: new Date(now).toISOString(),
            expires_at: new Date(now + 3_600_000).toISOString(),
          }));
          return thenableResult(Promise.resolve({ data, error: null }));
        },
      }),
    });

    const mod = await import("./wind-cache");
    mod.resetWindCacheBackoffForTests();

    const result = await mod.readWindForecastsForServe(ids, undefined, {
      chunkSize: mod.WARM_SERVE_READ_CHUNK_SIZE,
      budgetMs: mod.WARM_SERVE_READ_BUDGET_MS,
      concurrency: mod.WARM_SERVE_READ_CONCURRENCY,
      trimPayloadHours: 24,
    });

    expect(inCalls.every((c) => c.length <= mod.WARM_SERVE_READ_CHUNK_SIZE)).toBe(
      true,
    );
    expect(inCalls.length).toBe(3);
    expect(result.forecasts.size).toBe(25);
    for (const hourlyRow of result.forecasts.values()) {
      expect(hourlyRow.length).toBe(24);
    }
  });
});

describe("readWindForecastsForServe slice RPC", () => {
  beforeEach(() => {
    vi.resetModules();
    fromMock.mockReset();
  });

  it("uses the slice RPC when trimming, and falls back to the table when it is missing", async () => {
    const now = Date.now();
    const rows = (ids: string[], n: number) =>
      ids.map((spot_id) => ({
        spot_id,
        payload: hourly(n),
        fetched_at: new Date(now).toISOString(),
        expires_at: new Date(now + 3_600_000).toISOString(),
      }));
    const rpcCalls: Array<{ fn: string; args: Record<string, unknown> }> = [];
    let rpcMissing = false;
    const rpcMock = vi.fn((fn: string, args: Record<string, unknown>) => {
      rpcCalls.push({ fn, args });
      return {
        abortSignal: () =>
          Promise.resolve(
            rpcMissing
              ? { data: null, error: { code: "PGRST202", message: "Could not find the function" } }
              : { data: rows(args.p_spot_ids as string[], args.p_hours as number), error: null },
          ),
      };
    });
    fromMock.mockReturnValue({
      select: () => ({
        in: (_c: string, ids: string[]) => ({
          abortSignal: () => Promise.resolve({ data: rows(ids, 300), error: null }),
        }),
      }),
    });
    vi.doMock("@/lib/supabase/server", () => ({
      createServiceClient: () => ({ from: fromMock, rpc: rpcMock }),
    }));

    const mod = await import("./wind-cache");
    mod.resetWindCacheBackoffForTests();
    const sliced = await mod.readWindForecastsForServe(["a", "b"], undefined, {
      trimPayloadHours: 24,
    });
    expect(rpcCalls[0]).toEqual({
      fn: "wind_forecast_serve_slice",
      args: { p_spot_ids: ["a", "b"], p_hours: 24 },
    });
    expect(fromMock).not.toHaveBeenCalled();
    expect(sliced.forecasts.get("a")?.length).toBe(24);

    rpcMissing = true;
    const fallback = await mod.readWindForecastsForServe(["c"], undefined, {
      trimPayloadHours: 24,
    });
    expect(fromMock).toHaveBeenCalledTimes(1);
    expect(fallback.forecasts.get("c")?.length).toBe(24);

    // Once known missing, later reads go straight to the table.
    const callsBefore = rpcMock.mock.calls.length;
    await mod.readWindForecastsForServe(["d"], undefined, { trimPayloadHours: 24 });
    expect(rpcMock.mock.calls.length).toBe(callsBefore);
    vi.doUnmock("@/lib/supabase/server");
  });

  it("does not use the RPC for untrimmed reads", async () => {
    const rpcMock = vi.fn();
    fromMock.mockReturnValue({
      select: () => ({
        in: () => ({ abortSignal: () => Promise.resolve({ data: [], error: null }) }),
      }),
    });
    vi.doMock("@/lib/supabase/server", () => ({
      createServiceClient: () => ({ from: fromMock, rpc: rpcMock }),
    }));
    const mod = await import("./wind-cache");
    mod.resetWindCacheBackoffForTests();
    await mod.readWindForecastsForServe(["a"]);
    expect(rpcMock).not.toHaveBeenCalled();
    expect(fromMock).toHaveBeenCalledTimes(1);
    vi.doUnmock("@/lib/supabase/server");
  });
});
