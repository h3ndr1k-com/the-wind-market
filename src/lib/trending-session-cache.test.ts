import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { TrendingLiveCard } from "./trending-rank";
import {
  TRENDING_SESSION_STORAGE_KEY,
  readSessionTrendingCards,
  resolveTrendingDisplayCards,
  writeSessionTrendingCards,
} from "./trending-session-cache";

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
  bestSeasonLabel: "May–Sep",
};

describe("trending-session-cache", () => {
  const store = new Map<string, string>();

  beforeEach(() => {
    store.clear();
    vi.stubGlobal("sessionStorage", {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => {
        store.set(k, v);
      },
      removeItem: (k: string) => {
        store.delete(k);
      },
    });
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-11-30T16:00:00Z"));
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("persists and restores today's cards", () => {
    writeSessionTrendingCards([sample]);
    expect(store.has(TRENDING_SESSION_STORAGE_KEY)).toBe(true);
    expect(readSessionTrendingCards()).toEqual([sample]);
  });

  it("ignores empty writes and prefers SSR when present", () => {
    writeSessionTrendingCards([]);
    expect(store.size).toBe(0);
    writeSessionTrendingCards([sample]);
    expect(resolveTrendingDisplayCards([])).toEqual([sample]);
    expect(resolveTrendingDisplayCards([{ ...sample, spotId: "live" }])).toEqual([
      { ...sample, spotId: "live" },
    ]);
  });

  it("drops yesterday's session row", () => {
    writeSessionTrendingCards([sample], new Date("2026-11-29T16:00:00Z"));
    expect(readSessionTrendingCards(new Date("2026-11-30T16:00:00Z"))).toBeNull();
  });
});
