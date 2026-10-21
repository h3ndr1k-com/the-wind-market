import { afterEach, describe, expect, it, vi } from "vitest";

const fetchCached = vi.hoisted(() => vi.fn(async () => new Map()));
const getAllSpots = vi.hoisted(() => vi.fn(async () => [] as { id: string }[]));
const rankWorldwide = vi.hoisted(() =>
  vi.fn(() => [] as import("@/lib/trending-rank").TrendingLiveCard[]),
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
    getAllSpots.mockResolvedValue([]);
    fetchCached.mockResolvedValue(new Map());
    rankWorldwide.mockReturnValue([]);
    vi.useRealTimers();
  });

  it("does not cache an empty result for a day", async () => {
    const response = await GET(new Request("http://localhost/api/trending"));
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect(getCachedTrendingCards("kite")).toBeNull();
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
});
