import { describe, it, expect } from "vitest";
import { groupForecastByDay, isDayKiteable, MIN_KITEABLE_HOURS } from "./scoring";
import { HourlyWind } from "@/types";

// Build a 24-hour synthetic forecast. `time` is local (timezone=auto in
// wind-api), so "T12:00" here means local noon for the spot — the filter
// must accept it as daytime.
function hour(t: string, speed: number, gust = speed + 5, dir = 90): HourlyWind {
  return {
    time: t,
    windSpeedKts: speed,
    windDirectionDeg: dir,
    gustSpeedKts: gust,
  };
}

function dayHours(date: string, speedByHour: Record<number, number>): HourlyWind[] {
  return Array.from({ length: 24 }, (_, h) => {
    const t = `${date}T${h.toString().padStart(2, "0")}:00`;
    return hour(t, speedByHour[h] ?? 0);
  });
}

describe("groupForecastByDay (timezone contract)", () => {
  it("counts local 8–18 hours as daytime, regardless of UTC equivalent", () => {
    const forecast = dayHours("2026-04-19", {
      // 10 strong hours in local daytime (8–17)
      8: 20, 9: 20, 10: 22, 11: 22, 12: 24, 13: 24, 14: 22, 15: 20, 16: 18, 17: 16,
      // Low wind outside daytime
      0: 5, 5: 7,
    });
    const days = groupForecastByDay(forecast, "kite");
    expect(days).toHaveLength(1);
    const d = days[0];
    expect(d.daytime.length).toBe(11); // hours 8..18 inclusive
    // Kiteable hours count is a day-forecast field derived with the default
    // kite minKts (15): 20,20,22,22,24,24,22,20,18,16 = 10 of those are >=15
    expect(d.kiteableHours).toBeGreaterThanOrEqual(8);
  });

  it("groups multi-day forecasts by date", () => {
    const forecast = [
      ...dayHours("2026-04-19", { 12: 20 }),
      ...dayHours("2026-04-20", { 12: 25 }),
      ...dayHours("2026-04-21", { 12: 10 }),
    ];
    const days = groupForecastByDay(forecast, "kite");
    expect(days).toHaveLength(3);
    expect(days.map((d) => d.date)).toEqual([
      "2026-04-19",
      "2026-04-20",
      "2026-04-21",
    ]);
  });

  it("produces higher scores for stronger sustained wind", () => {
    const strong = groupForecastByDay(dayHours("2026-04-19", {
      8: 22, 9: 22, 10: 22, 11: 22, 12: 22, 13: 22, 14: 22, 15: 22, 16: 22, 17: 22,
    }), "kite")[0];
    const weak = groupForecastByDay(dayHours("2026-04-19", {
      8: 10, 9: 10, 10: 10, 11: 10, 12: 10, 13: 10, 14: 10, 15: 10, 16: 10, 17: 10,
    }), "kite")[0];
    expect(strong.score).toBeGreaterThan(weak.score);
  });
});

describe("isDayKiteable", () => {
  it("requires at least MIN_KITEABLE_HOURS hours above threshold", () => {
    const day = groupForecastByDay(dayHours("2026-04-19", {
      10: 20, 11: 20, 12: 20, // 3 hours at 20kt
      13: 5, 14: 5, 15: 5,
    }), "kite")[0];
    expect(isDayKiteable(day, 15)).toBe(MIN_KITEABLE_HOURS <= 3);
  });

  it("returns false when only 1 strong gust hour exists", () => {
    const day = groupForecastByDay(dayHours("2026-04-19", {
      12: 30, // single spike
      8: 5, 9: 5, 10: 5, 11: 5, 13: 5, 14: 5,
    }), "kite")[0];
    expect(isDayKiteable(day, 15)).toBe(false);
  });
});
