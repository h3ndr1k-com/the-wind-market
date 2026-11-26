import { beforeEach, describe, expect, it, vi } from "vitest";
import type { KiteSpot } from "@/types";

const rows = vi.hoisted(() => ({ value: [] as Array<Record<string, string>>, error: null as null | { message: string } }));
const fetchShared = vi.hoisted(() => vi.fn());
const added = vi.hoisted(() => [] as string[]);
const flushed = vi.hoisted(() => ({ count: 0 }));
const pacing = vi.hoisted(() => [] as Array<number | null>);
const cacheReads = vi.hoisted(() => ({ get: vi.fn(), stale: vi.fn() }));

vi.mock("@/lib/supabase/server", () => ({
  createServiceClient: () => ({
    from: () => ({
      select: (cols: string) => {
        if (cols.includes("payload")) throw new Error("planWarm must not read payloads");
        return {
          in: () => ({
            abortSignal: async () => ({ data: rows.error ? null : rows.value, error: rows.error }),
          }),
        };
      },
    }),
  }),
}));
vi.mock("@/lib/wind-cache", () => ({
  getCachedWindForecasts: cacheReads.get,
  getStaleWindForecasts: cacheReads.stale,
}));
vi.mock("@/lib/wind-api", () => ({
  SPOT_REFRESH_CONCURRENCY: 1,
  fetchSpotForecastShared: fetchShared,
  setOpenMeteoRequestsPerMinute: (rpm: number | null) => pacing.push(rpm),
  WindWriteBuffer: class {
    written = 0;
    failed = 0;
    add(id: string) {
      added.push(id);
      this.written += 1;
    }
    async flush() {
      flushed.count += 1;
    }
  },
}));

import { planWarm, runWindWarm } from "./wind-warm";

const spot = (id: string) => ({ id, name: id, lat: 0, lon: 0 }) as KiteSpot;
const ok = { hourly: [{ time: "2026-11-26T12:00" }], owner: true };
const far = () => Date.now() + 60_000;

beforeEach(() => {
  fetchShared.mockReset();
  added.length = 0;
  flushed.count = 0;
  pacing.length = 0;
  rows.error = null;
});

describe("planWarm", () => {
  it("orders missing first, then expired stalest-first, skips fresh, counts servable", async () => {
    const now = Date.now();
    const iso = (ms: number) => new Date(ms).toISOString();
    rows.value = [
      { spot_id: "fresh", fetched_at: iso(now), expires_at: iso(now + 3_600_000) },
      { spot_id: "old", fetched_at: iso(now - 30 * 3_600_000), expires_at: iso(now - 1) },
      { spot_id: "older", fetched_at: iso(now - 40 * 3_600_000), expires_at: iso(now - 1) },
      { spot_id: "ancient", fetched_at: iso(now - 72 * 3_600_000), expires_at: iso(now - 1) },
    ];
    const res = await planWarm(["fresh", "old", "missing", "older", "ancient"].map(spot));
    expect(res.plan.map((s) => s.id)).toEqual(["missing", "ancient", "older", "old"]);
    expect(res.fresh).toBe(1);
    expect(res.servable).toBe(3);
    expect(res.total).toBe(5);
  });

  it("throws when the table can't be read", async () => {
    rows.error = { message: "boom" };
    await expect(planWarm([spot("a")])).rejects.toThrow(/boom/);
  });
});

describe("runWindWarm", () => {
  it("fetches every planned spot, writes them, paces and never reads payloads", async () => {
    fetchShared.mockResolvedValue(ok);
    const res = await runWindWarm(["a", "b", "c"].map(spot), { deadlineAt: far() });
    expect(added).toEqual(["a", "b", "c"]);
    expect(res).toMatchObject({ planned: 3, attempted: 3, fetched: 3, written: 3, stoppedReason: "done" });
    expect(flushed.count).toBe(1);
    expect(pacing).toEqual([300, null]);
    expect(cacheReads.get).not.toHaveBeenCalled();
    expect(cacheReads.stale).not.toHaveBeenCalled();
  });

  it("stops on an hourly/daily quota 429 and still flushes buffered rows", async () => {
    fetchShared
      .mockResolvedValueOnce(ok)
      .mockResolvedValueOnce({ hourly: [], owner: true, rateLimited: "day" });
    const res = await runWindWarm(["a", "b", "c", "d"].map(spot), { deadlineAt: far() });
    expect(res.stoppedReason).toBe("quota_day");
    expect(res.written).toBe(1);
    expect(res.attempted).toBe(2);
    expect(fetchShared).toHaveBeenCalledTimes(2);
    expect(flushed.count).toBe(1);
  });

  it("pauses on a per-minute 429 and retries that spot once", async () => {
    fetchShared
      .mockResolvedValueOnce({ hourly: [], owner: true, rateLimited: "minute" })
      .mockResolvedValue(ok);
    const sleeps: number[] = [];
    let clock = Date.now();
    vi.spyOn(Date, "now").mockImplementation(() => clock);
    const res = await runWindWarm(["a", "b"].map(spot), {
      deadlineAt: clock + 10 * 60_000,
      sleep: async (ms) => {
        sleeps.push(ms);
        clock += ms;
      },
    });
    vi.restoreAllMocks();
    expect(sleeps).toHaveLength(1);
    expect(fetchShared.mock.calls.map((c) => (c[0] as KiteSpot).id)).toEqual(["a", "b", "a"]);
    expect(res).toMatchObject({ fetched: 2, fetchFailed: 0, stoppedReason: "done", rateLimited: { minute: 1 } });
  });

  it("starts no new spot after the deadline", async () => {
    fetchShared.mockResolvedValue(ok);
    const res = await runWindWarm(["a", "b"].map(spot), { deadlineAt: Date.now() - 1 });
    expect(fetchShared).not.toHaveBeenCalled();
    expect(res.stoppedReason).toBe("deadline");
  });

  it("counts empty, non-rate-limited fetches as failures and keeps going", async () => {
    fetchShared.mockResolvedValueOnce({ hourly: [], owner: true }).mockResolvedValue(ok);
    const res = await runWindWarm(["a", "b"].map(spot), { deadlineAt: far() });
    expect(res).toMatchObject({ fetched: 1, fetchFailed: 1, stoppedReason: "done" });
  });
});
