import { describe, it, expect } from "vitest";
import type { HourlyWind } from "@/types";
import type { TrendingLiveCard } from "@/lib/trending-rank";
import {
  applyTodayWindKts,
  filterByMinTodayKts,
  sortByTodayKts,
  todayDaytimeAvgKts,
  todayWindSummary,
} from "./today-wind";

function hour(time: string, windSpeedKts: number): HourlyWind {
  return {
    time,
    windSpeedKts,
    windDirectionDeg: 90,
    gustSpeedKts: windSpeedKts + 2,
  };
}

function daytimeDay(date: string, speed: number): HourlyWind[] {
  return Array.from({ length: 11 }, (_, i) =>
    hour(`${date}T${String(8 + i).padStart(2, "0")}:00`, speed),
  );
}

const card = (id: string, kts: number, stars = 4.4): TrendingLiveCard => ({
  spotId: id,
  destinationId: id,
  name: id,
  country: "Test",
  skillLevels: ["intermediate"],
  conditions: ["flat"],
  windValueStars: stars,
  avgWindSpeedKts: kts,
  siblingNames: [],
  nearestAirport: "AAA",
  beginnerFriendly: false,
  bestSeasonLabel: "Jun–Aug",
});

describe("todayDaytimeAvgKts", () => {
  it("uses the first forecast day's daytime mean, not a 7-day or monthly mean", () => {
    const hourly = [
      ...daytimeDay("2026-09-24", 26),
      ...daytimeDay("2026-09-25", 10),
    ];
    expect(todayDaytimeAvgKts(hourly)).toBe(26);
  });

  it("returns null for an empty forecast", () => {
    expect(todayDaytimeAvgKts([])).toBeNull();
  });
});

describe("todayWindSummary", () => {
  it("scores today's live wind, not a cloned climatology 4.4", () => {
    const twenty = todayWindSummary(daytimeDay("2026-09-24", 20));
    const twentyFour = todayWindSummary(daytimeDay("2026-09-24", 24));
    expect(twenty?.kts).toBe(20);
    expect(twentyFour?.kts).toBe(24);
    expect(twenty?.stars).not.toBe(twentyFour?.stars);
    expect(twentyFour!.stars).toBeGreaterThan(twenty!.stars);
  });

  it("uses today's day only when later days are calmer", () => {
    const hourly = [
      ...daytimeDay("2026-09-24", 24),
      ...daytimeDay("2026-09-25", 8),
    ];
    expect(todayWindSummary(hourly)?.kts).toBe(24);
  });
});

describe("applyTodayWindKts", () => {
  it("replaces climatology kts and stars with today's forecast; zeros misses", () => {
    const cards = [card("windy", 18, 4.4), card("missing", 18, 4.4)];
    const forecasts = new Map<string, HourlyWind[]>([
      ["windy", daytimeDay("2026-09-24", 22)],
    ]);
    const out = applyTodayWindKts(cards, forecasts);
    expect(out[0].avgWindSpeedKts).toBe(22);
    expect(out[1].avgWindSpeedKts).toBe(0);
    expect(out[0].windValueStars).not.toBe(4.4);
    expect(out[1].windValueStars).toBe(0);
  });
});

describe("filterByMinTodayKts", () => {
  it("drops anything below 20 kt and does not backfill", () => {
    const out = filterByMinTodayKts([
      card("a", 24),
      card("b", 19),
      card("c", 20),
      card("d", 8),
    ]);
    expect(out.map((c) => c.spotId)).toEqual(["a", "c"]);
  });

  it("returns an empty list when nothing worldwide is at 20 kt", () => {
    expect(filterByMinTodayKts([card("a", 18), card("b", 12)])).toEqual([]);
  });
});

describe("sortByTodayKts", () => {
  it("puts live kts first, strongest today first", () => {
    const sorted = sortByTodayKts([
      card("a", 0),
      card("b", 12),
      card("c", 24),
    ]);
    expect(sorted.map((c) => c.spotId)).toEqual(["c", "b", "a"]);
  });
});
