import { describe, expect, it } from "vitest";
import type { HourlyWind } from "@/types";
import { groupForecastByDay, kiteableHoursPct, summarizeRidingTime, summarizeSpotPageWind } from "@/lib/scoring";

function day(date: string, ridingHours: number, daylightHours = 12): HourlyWind[] {
  return Array.from({ length: 24 }, (_, hour) => ({
    time: date + "T" + String(hour).padStart(2, "0") + ":00",
    isDay: hour >= 6 && hour < 6 + daylightHours,
    windSpeedKts: hour >= 6 && hour < 6 + ridingHours ? 20 : 5,
    gustSpeedKts: 22,
    windDirectionDeg: 90,
  }));
}

describe("eight-hour daylight riding day", () => {
  it("counts four daylight riding hours as 50% and eight as 100%", () => {
    expect(kiteableHoursPct(day("2026-10-17", 4), 15)).toBe(50);
    expect(kiteableHoursPct(day("2026-10-17", 8), 15)).toBe(100);
  });

  it("caps each day separately so long windy days cannot offset calm days", () => {
    const forecast = [...day("2026-10-17", 12), ...day("2026-10-18", 0)];
    expect(summarizeRidingTime(forecast, 15)).toEqual({
      rideableHours: 8, dayCount: 2, rideableHoursPct: 50, estimatedDaylight: false,
    });
  });

  it("excludes windy nights and includes early daylight outside the old local-hour window", () => {
    const forecast = day("2026-10-17", 4).map((hour) => ({ ...hour, windSpeedKts: hour.isDay ? hour.windSpeedKts : 25, gustSpeedKts: 26 }));
    expect(kiteableHoursPct(forecast, 15)).toBe(50);
    expect(groupForecastByDay(forecast)[0].daytime[0].time).toBe("2026-10-17T06:00");
  });

  it("keeps the eight-hour target during short winter days and polar night", () => {
    expect(kiteableHoursPct(day("2026-12-17", 12, 4), 15)).toBe(50);
    expect(kiteableHoursPct(day("2026-12-17", 12, 0), 15)).toBe(0);
  });

  it("preserves threshold and gust quality gates", () => {
    const forecast = day("2026-10-17", 8).map((hour, i) => ({ ...hour, windSpeedKts: hour.isDay ? 13 : 5, gustSpeedKts: i === 6 ? 30 : 14 }));
    expect(kiteableHoursPct(forecast, 15)).toBe(0);
    expect(kiteableHoursPct(forecast, 12)).toBe(100);
    expect(summarizeRidingTime(forecast.slice(6, 10), 12).rideableHours).toBe(3);
  });

  it("uses the legacy local-hour approximation only when daylight metadata is missing", () => {
    const legacy = day("2026-10-17", 4).map((hour) => ({ ...hour, isDay: undefined }));
    const summary = summarizeRidingTime(legacy, 15);
    expect(summary.estimatedDaylight).toBe(true);
    expect(summary.rideableHoursPct).toBe(25);
  });

  it("counts a partially observed day against the full target instead of reporting 100%", () => {
    expect(kiteableHoursPct(day("2026-10-17", 8).slice(6, 8), 15)).toBe(25);
    expect(summarizeRidingTime([], 15).rideableHoursPct).toBe(0);
  });

  it("shares the same coverage between cards and spot summary over the supplied period", () => {
    const forecast = [...day("2026-10-17", 4), ...day("2026-10-18", 8)];
    expect(summarizeSpotPageWind(forecast, "kite", 15).rideableHoursPct).toBe(kiteableHoursPct(forecast, 15));
  });
});
