import { afterEach, describe, expect, it, vi } from "vitest";

const fetchCached = vi.hoisted(() => vi.fn(async () => new Map()));
const getAllSpots = vi.hoisted(() => vi.fn(async () => [] as { id: string }[]));
const rankWorldwide = vi.hoisted(() =>
  vi.fn(() => [] as import("@/lib/trending-rank").TrendingLiveCard[]),
);
const readWarm = vi.hoisted(() =>
  vi.fn(async (_opts?: { maxStaleMs?: number }): Promise<unknown> => null),
);

vi.mock("@/lib/spots-db", () => ({
  getAllSpots: () => getAllSpots(),
  getSpotsByIds: () => [],
}));
vi.mock("@/lib/wind-api", () => ({
  fetchCachedWindForecasts: fetchCached,
  fetchAllWindForecasts: async () => new Map(),
}));
vi.mock("@/lib/trending-rank", () => ({
  rankTrendingWorldwide: rankWorldwide,
}));
vi.mock("@/lib/trending-warm-cache", () => ({
  TRENDING_WARM_STALE_FALLBACK_MS: 48 * 60 * 60 * 1000,
  readTrendingWarmBundle: (opts?: { maxStaleMs?: number }) => readWarm(opts),
}));

import { GET } from "./route";
import {
  TRENDING_CACHE_TTL_MS,
  clearTrendingCache,
  getCachedTrendingCards,
  setCachedTrendingCards,
} from "@/lib/trending-cache";
import type { TrendingLiveCard } from "@/lib/trending-rank";

const sample: TrendingLiveCard = {
  spotId: "tarifa",
  destinationId: "tarifa",
  name: "Tarifa",
  country: "Spain",
  skillLevels: ["intermediate"],
  conditions: ["chop"],
  windValueStars: 4.5,
  avgWindSpeedKts: 22,
  siblingNames: [],
  nearestAirport: "XRY",
  beginnerFriendly: false,
  bestSeasonLabel: "May-Sep",
};

describe("trending outage recovery", () => {
  afterEach(() => {
    clearTrendingCache();
    fetchCached.mockReset();
    getAllSpots.mockReset();
    rankWorldwide.mockReset();
    readWarm.mockReset();
    getAllSpots.mockResolvedValue([]);
    fetchCached.mockResolvedValue(new Map());
    rankWorldwide.mockReturnValue([]);
    readWarm.mockResolvedValue(null);
    vi.useRealTimers();
  });

  it("does not cache an empty result for a day", async () => {
    const response = await GET(new Request("http://localhost/api/trending"));
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect(getCachedTrendingCards("kite")).toBeNull();
  });

  it("serves warm-wind L2 bundle before ranking forecasts", async () => {
    readWarm.mockResolvedValue({
      kind: "trending_bundle_v1",
      computedAt: 1_700_000_000_000,
      today: [],
      bySport: { kite: [sample], wing: [], windsurf: [] },
    });

    const response = await GET(new Request("http://localhost/api/trending"));
    const body = await response.json();
    expect(body.cards).toEqual([sample]);
    expect(body.computedAt).toBe(1_700_000_000_000);
    expect(response.headers.get("X-Trending-Cache")).toBe("warm");
    expect(fetchCached).not.toHaveBeenCalled();
    expect(rankWorldwide).not.toHaveBeenCalled();
    expect(getCachedTrendingCards("kite")?.cards).toEqual([sample]);
  });

  it("serves last-good when L2 read returns no forecasts", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-09-10T12:00:00Z"));
    setCachedTrendingCards("kite", [sample]);
    vi.advanceTimersByTime(TRENDING_CACHE_TTL_MS);
    expect(getCachedTrendingCards("kite")).toBeNull();

    getAllSpots.mockResolvedValue([{ id: "a" }, { id: "b" }]);
    fetchCached.mockResolvedValue(new Map());
    rankWorldwide.mockReturnValue([]);

    const response = await GET(new Request("http://localhost/api/trending"));
    const body = await response.json();
    expect(body.cards).toEqual([sample]);
    expect(response.headers.get("X-Trending-Cache")).toBe("last-good");
    expect(rankWorldwide).not.toHaveBeenCalled();
  });

  it("returns 503 read-failed when L2 empty and no last-good", async () => {
    getAllSpots.mockResolvedValue([{ id: "a" }, { id: "b" }]);
    fetchCached.mockResolvedValue(new Map());
    rankWorldwide.mockReturnValue([]);

    const response = await GET(new Request("http://localhost/api/trending"));
    const body = await response.json();
    expect(response.status).toBe(503);
    expect(body.cards).toEqual([]);
    expect(body.error).toBe("trending_read_failed");
    expect(response.headers.get("X-Trending-Cache")).toBe("read-failed");
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect(rankWorldwide).not.toHaveBeenCalled();
  });

  it("serves stale-warm without minting a fresh 24h L1 cache entry", async () => {
    getAllSpots.mockResolvedValue([{ id: "a" }, { id: "b" }]);
    fetchCached.mockResolvedValue(new Map());
    rankWorldwide.mockReturnValue([]);
    // Fresh warm miss, then disaster stale-warm hit.
    readWarm
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({
        kind: "trending_bundle_v1",
        computedAt: 1_700_000_000_000,
        today: [sample],
        bySport: { kite: [sample], wing: [], windsurf: [] },
      });

    const response = await GET(new Request("http://localhost/api/trending"));
    const body = await response.json();
    expect(response.status).toBe(200);
    expect(body.cards).toEqual([sample]);
    expect(response.headers.get("X-Trending-Cache")).toBe("stale-warm");
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect(getCachedTrendingCards("kite")).toBeNull();
    expect(readWarm).toHaveBeenCalledTimes(2);
  });
});
