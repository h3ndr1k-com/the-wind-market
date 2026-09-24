import { describe, it, expect } from "vitest";
import type { HourlyWind } from "@/types";
import type { TrendingLiveCard } from "@/lib/trending-rank";
import {
  applyTodayWindKts,
  sortByTodayKts,
  todayDaytimeAvgKts,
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

const card = (id: string, kts: number): TrendingLiveCard => ({
  spotId: id,
  destinationId: id,
  name: id,
  country: "Test",
  skillLevels: ["intermediate"],
  conditions: ["flat"],
  windValueStars: 4.4,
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

describe("applyTodayWindKts", () => {
  it("replaces climatology kts with today's forecast and zeros misses", () => {
    const cards = [card("windy", 18), card("missing", 18)];
    const forecasts = new Map<string, HourlyWind[]>([
      ["windy", daytimeDay("2026-09-24", 22)],
    ]);
    const out = applyTodayWindKts(cards, forecasts);
    expect(out[0].avgWindSpeedKts).toBe(22);
    expect(out[1].avgWindSpeedKts).toBe(0);
    expect(out[0].windValueStars).toBe(4.4);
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
