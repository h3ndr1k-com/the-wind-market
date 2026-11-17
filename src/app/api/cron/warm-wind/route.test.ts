import { describe, expect, it, vi } from "vitest";

const fetched = vi.hoisted(() => [] as string[]);
const written = vi.hoisted(() => [] as string[][]);
const trendingCompute = vi.hoisted(() => vi.fn(async () => ({ wrote: true })));
const rows = vi.hoisted(() => ({ value: [] as Array<Record<string, string>> }));

vi.mock("@/lib/cron-auth", () => ({ authorizeCron: () => ({ ok: true }) }));
vi.mock("@/lib/spots-db", () => ({
  getAllSpots: async () => [
    { id: "fresh", name: "Fresh" },
    { id: "expired", name: "Expired" },
    { id: "missing", name: "Missing" },
  ],
}));
vi.mock("@/lib/supabase/server", () => ({
  createServiceClient: () => ({
    from: () => ({
      select: () => ({
        in: () => ({ abortSignal: async () => ({ data: rows.value, error: null }) }),
      }),
    }),
  }),
}));
vi.mock("@/lib/trending-warm-compute", () => ({ computeAndStoreTrendingWarm: trendingCompute }));
vi.mock("@/lib/wind-api", () => ({
  SPOT_REFRESH_CONCURRENCY: 1,
  fetchSpotForecastShared: async (spot: { id: string }) => {
    fetched.push(spot.id);
    return { hourly: [{ time: "2026-11-17T12:00" }], owner: true };
  },
  WindWriteBuffer: class {
    ids: string[] = [];
    add(id: string) {
      this.ids.push(id);
    }
    async flush() {
      written.push(this.ids);
    }
  },
}));

import { GET } from "./route";

describe("/api/cron/warm-wind", () => {
  it("skips spots whose L2 row is still fresh and writes the rest in one batch", async () => {
    const now = Date.now();
    rows.value = [
      { spot_id: "fresh", fetched_at: new Date(now).toISOString(), expires_at: new Date(now + 3_600_000).toISOString() },
      { spot_id: "expired", fetched_at: new Date(now - 7e6).toISOString(), expires_at: new Date(now - 1000).toISOString() },
    ];
    const res = await GET(new Request("http://x/api/cron/warm-wind") as never);
    const body = await res.json();
    expect(fetched).toEqual(["missing", "expired"]);
    expect(written).toEqual([["missing", "expired"]]);
    expect(body.planned).toBe(2);
    expect(trendingCompute).toHaveBeenCalledTimes(1);
  });

  it("skips the trending rebuild when nothing needed refreshing", async () => {
    fetched.length = 0;
    trendingCompute.mockClear();
    const later = new Date(Date.now() + 3_600_000).toISOString();
    rows.value = ["fresh", "expired", "missing"].map((spot_id) => ({
      spot_id,
      fetched_at: new Date().toISOString(),
      expires_at: later,
    }));
    const res = await GET(new Request("http://x/api/cron/warm-wind") as never);
    expect((await res.json()).planned).toBe(0);
    expect(fetched).toEqual([]);
    expect(trendingCompute).not.toHaveBeenCalled();
  });
});
