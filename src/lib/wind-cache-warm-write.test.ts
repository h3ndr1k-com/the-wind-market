import { afterEach, describe, expect, it, vi } from "vitest";

const upsertMock = vi.hoisted(() => vi.fn());

vi.mock("@/lib/supabase/server", () => ({
  createServiceClient: () => ({
    from: () => ({ upsert: upsertMock }),
  }),
}));

const hour = [{ time: "2026-11-26T12:00", windSpeedKts: 18, windDirectionDeg: 90, gustSpeedKts: 22 }];
const rows = (n: number) => Array.from({ length: n }, (_, i) => ({ spotId: `s${i}`, hourly: hour }));
const respond = (result: unknown) => ({ abortSignal: async () => result });

describe("upsertWindForecastsWarm", () => {
  afterEach(async () => {
    upsertMock.mockReset();
    const mod = await import("./wind-cache");
    mod.resetWindCacheBackoffForTests();
  });

  it("writes in chunks of WARM_WRITE_CHUNK_SIZE and reports written rows", async () => {
    upsertMock.mockReturnValue(respond({ error: null }));
    const mod = await import("./wind-cache");
    const res = await mod.upsertWindForecastsWarm(rows(12));
    expect(upsertMock.mock.calls.map((c) => (c[0] as unknown[]).length)).toEqual([5, 5, 2]);
    expect(res).toEqual({ written: 12, failed: 0 });
  });

  it("retries a failed chunk with waits and never trips the render-path backoff", async () => {
    upsertMock
      .mockReturnValueOnce({ abortSignal: async () => { throw new Error("aborted"); } })
      .mockReturnValueOnce(respond({ error: null }))
      .mockReturnValueOnce(respond({ error: { message: "schema cache" } }))
      .mockReturnValueOnce(respond({ error: { message: "schema cache" } }))
      .mockReturnValueOnce(respond({ error: { message: "schema cache" } }));
    const sleeps: number[] = [];
    const mod = await import("./wind-cache");
    const res = await mod.upsertWindForecastsWarm(rows(10), async (ms) => {
      sleeps.push(ms);
    });
    expect(upsertMock).toHaveBeenCalledTimes(5);
    expect(sleeps).toEqual([2_000, 2_000, 5_000]);
    expect(res).toEqual({ written: 5, failed: 5 });
    expect(mod.isWindCacheInBackoff()).toBe(false);
  });

  it("counts invalid forecasts as failed without sending them", async () => {
    upsertMock.mockReturnValue(respond({ error: null }));
    const mod = await import("./wind-cache");
    const res = await mod.upsertWindForecastsWarm([{ spotId: "bad", hourly: [] }]);
    expect(upsertMock).not.toHaveBeenCalled();
    expect(res).toEqual({ written: 0, failed: 1 });
  });
});
