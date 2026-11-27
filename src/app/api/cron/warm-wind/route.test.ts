import { describe, expect, it, vi } from "vitest";

const trendingCompute = vi.hoisted(() => vi.fn(async () => ({ wrote: true })));
const planned = vi.hoisted(() => ({ ids: [] as string[], error: null as Error | null }));
const runs = vi.hoisted(() => [] as string[][]);

vi.mock("@/lib/cron-auth", () => ({ authorizeCron: () => ({ ok: true }) }));
vi.mock("@/lib/spots-db", () => ({
  getAllSpots: async () => ["fresh", "expired", "missing"].map((id) => ({ id, name: id })),
}));
vi.mock("@/lib/trending-warm-compute", () => ({ computeAndStoreTrendingWarm: trendingCompute }));
vi.mock("@/lib/wind-warm", () => ({
  planWarm: async () => {
    if (planned.error) throw planned.error;
    return { plan: planned.ids.map((id) => ({ id })), fresh: 0, servable: 0, total: 3 };
  },
  runWindWarm: async (plan: Array<{ id: string }>) => {
    runs.push(plan.map((s) => s.id));
    return {
      planned: plan.length,
      attempted: plan.length,
      fetched: plan.length,
      written: plan.length,
      writeFailed: 0,
      fetchFailed: 0,
      rateLimited: {},
      stoppedReason: "done",
      durationMs: 1,
    };
  },
}));

import { GET } from "./route";

describe("/api/cron/warm-wind", () => {
  it("warms only the planned (stale) spots and rebuilds trending", async () => {
    planned.ids = ["missing", "expired"];
    const res = await GET(new Request("http://x/api/cron/warm-wind") as never);
    const body = await res.json();
    expect(runs.at(-1)).toEqual(["missing", "expired"]);
    expect(body.planned).toBe(2);
    expect(body.written).toBe(2);
    expect(trendingCompute).toHaveBeenCalledTimes(1);
  });

  it("skips the trending rebuild when nothing needed refreshing", async () => {
    trendingCompute.mockClear();
    planned.ids = [];
    const res = await GET(new Request("http://x/api/cron/warm-wind") as never);
    expect((await res.json()).planned).toBe(0);
    expect(trendingCompute).not.toHaveBeenCalled();
  });

  it("returns 503 instead of warming everything when planning fails", async () => {
    planned.error = new Error("db down");
    const before = runs.length;
    const res = await GET(new Request("http://x/api/cron/warm-wind") as never);
    expect(res.status).toBe(503);
    expect(runs.length).toBe(before);
    planned.error = null;
  });
});
