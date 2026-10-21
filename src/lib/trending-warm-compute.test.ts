import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { TrendingLiveCard } from "./trending-rank";

const fetchCached = vi.hoisted(() => vi.fn());
const getAllSpots = vi.hoisted(() => vi.fn());
const rankToday = vi.hoisted(() => vi.fn());
const rankWorldwide = vi.hoisted(() => vi.fn());
const writeBundle = vi.hoisted(() => vi.fn());

vi.mock("@/lib/spots-db", () => ({
  getAllSpots: () => getAllSpots(),
}));
vi.mock("@/lib/wind-api", () => ({
  fetchCachedWindForecasts: (
    spots: unknown,
    options?: unknown,
  ) => fetchCached(spots, options),
}));
vi.mock("@/lib/trending-rank", () => ({
  rankTrendingToday: (
    spots: unknown,
    forecasts: unknown,
    limit?: unknown,
  ) => rankToday(spots, forecasts, limit),
  rankTrendingWorldwide: (
    spots: unknown,
    forecasts: unknown,
    sport: unknown,
  ) => rankWorldwide(spots, forecasts, sport),
}));
vi.mock("@/lib/trending-warm-cache", () => ({
  writeTrendingWarmBundle: (bundle: unknown) => writeBundle(bundle),
}));

import { computeAndStoreTrendingWarm } from "./trending-warm-compute";

const card: TrendingLiveCard = {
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

describe("computeAndStoreTrendingWarm", () => {
  beforeEach(() => {
    fetchCached.mockReset();
    getAllSpots.mockReset();
    rankToday.mockReset();
    rankWorldwide.mockReset();
    writeBundle.mockReset();
    getAllSpots.mockResolvedValue([{ id: "a" }, { id: "b" }]);
    fetchCached.mockResolvedValue(new Map([["a", []]]));
    rankToday.mockReturnValue([card]);
    rankWorldwide.mockImplementation(
      (_s: unknown, _f: unknown, sport: string) =>
        sport === "kite" ? [card] : [],
    );
    writeBundle.mockResolvedValue(true);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("ranks today + all sports and writes one bundle", async () => {
    const result = await computeAndStoreTrendingWarm();
    expect(fetchCached).toHaveBeenCalledWith(
      [{ id: "a" }, { id: "b" }],
      { backgroundRefresh: false },
    );
    expect(rankToday).toHaveBeenCalled();
    expect(rankWorldwide).toHaveBeenCalledTimes(3);
    expect(writeBundle).toHaveBeenCalledWith(
      expect.objectContaining({
        today: [card],
        bySport: {
          kite: [card],
          wing: [],
          windsurf: [],
        },
      }),
    );
    expect(result.wrote).toBe(true);
    expect(result.todayCount).toBe(1);
    expect(result.bySport.kite).toBe(1);
    expect(result.forecastCount).toBe(1);
  });
});
