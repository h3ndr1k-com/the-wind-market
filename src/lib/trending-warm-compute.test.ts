import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { TrendingLiveCard } from "./trending-rank";

const getAllSpots = vi.hoisted(() => vi.fn());
const rankToday = vi.hoisted(() => vi.fn());
const rankWorldwide = vi.hoisted(() => vi.fn());
const writeBundle = vi.hoisted(() => vi.fn());
const readServe = vi.hoisted(() => vi.fn());

vi.mock("@/lib/spots-db", () => ({
  getAllSpots: () => getAllSpots(),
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
vi.mock("@/lib/wind-cache", async () => {
  const actual = await vi.importActual<typeof import("./wind-cache")>(
    "./wind-cache",
  );
  return {
    ...actual,
    readWindForecastsForServe: (
      ids: string[],
      stale?: number,
      opts?: unknown,
    ) => readServe(ids, stale, opts),
  };
});

import { computeAndStoreTrendingWarm } from "./trending-warm-compute";
import {
  TRENDING_SERVE_PAYLOAD_HOURS,
  WARM_SERVE_READ_BUDGET_MS,
  WARM_SERVE_READ_CHUNK_SIZE,
  WARM_SERVE_READ_CHUNK_TIMEOUT_MS,
  WARM_SERVE_READ_CONCURRENCY,
} from "./wind-cache";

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
    getAllSpots.mockReset();
    rankToday.mockReset();
    rankWorldwide.mockReset();
    writeBundle.mockReset();
    readServe.mockReset();
    getAllSpots.mockResolvedValue([{ id: "a" }, { id: "b" }]);
    readServe.mockResolvedValue({
      forecasts: new Map([["a", []]]),
      needsRefresh: [],
      incomplete: false,
    });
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

  it("ranks today + all sports and writes one bundle with warm read profile", async () => {
    const result = await computeAndStoreTrendingWarm();
    expect(readServe).toHaveBeenCalledWith(
      ["a", "b"],
      48 * 60 * 60 * 1000,
      {
        chunkSize: WARM_SERVE_READ_CHUNK_SIZE,
        budgetMs: WARM_SERVE_READ_BUDGET_MS,
        concurrency: WARM_SERVE_READ_CONCURRENCY,
        chunkTimeoutMs: WARM_SERVE_READ_CHUNK_TIMEOUT_MS,
        trimPayloadHours: TRENDING_SERVE_PAYLOAD_HOURS,
      },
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
    expect(result.incomplete).toBe(false);
  });
});
