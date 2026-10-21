import { describe, it, expect, beforeEach, vi, afterEach } from "vitest";
import {
  TRENDING_CACHE_TTL_MS,
  clearTrendingCache,
  getCachedTrendingCards,
  getLastGoodTrendingCards,
  setCachedTrendingCards,
} from "./trending-cache";
import type { TrendingLiveCard } from "./trending-rank";

const sampleCard: TrendingLiveCard = {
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
  bestSeasonLabel: "May–Sep",
};

describe("trending-cache", () => {
  beforeEach(() => {
    clearTrendingCache();
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-09-10T12:00:00Z"));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("returns null on miss", () => {
    expect(getCachedTrendingCards("kite")).toBeNull();
  });

  it("returns cards on hit within TTL", () => {
    setCachedTrendingCards("kite", [sampleCard]);
    const hit = getCachedTrendingCards("kite");
    expect(hit?.cards).toEqual([sampleCard]);
    expect(hit?.computedAt).toBe(Date.now());
  });

  it("expires entries after TTL", () => {
    setCachedTrendingCards("kite", [sampleCard]);
    vi.advanceTimersByTime(TRENDING_CACHE_TTL_MS);
    expect(getCachedTrendingCards("kite")).toBeNull();
  });

  it("keys separately by sport", () => {
    setCachedTrendingCards("kite", [sampleCard]);
    expect(getCachedTrendingCards("wing")).toBeNull();
  });

  it("does not cache an empty list", () => {
    setCachedTrendingCards("kite", []);
    expect(getCachedTrendingCards("kite")).toBeNull();
    expect(getLastGoodTrendingCards("kite")).toBeNull();
  });

  it("keeps last-good after TTL expiry", () => {
    setCachedTrendingCards("kite", [sampleCard]);
    vi.advanceTimersByTime(TRENDING_CACHE_TTL_MS);
    expect(getCachedTrendingCards("kite")).toBeNull();
    expect(getLastGoodTrendingCards("kite")?.cards).toEqual([sampleCard]);
  });
});
