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

describe("daylight-hour trip ride %", () => {
  it("counts four windy of twelve daylight hours as 33%", () => {
    expect(kiteableHoursPct(day("2026-10-17", 4), 15)).toBe(33);
    expect(kiteableHoursPct(day("2026-10-17", 12), 15)).toBe(100);
  });

  it("does not cap long windy days — trip % uses all daylight hours", () => {
    const forecast = [...day("2026-10-17", 12), ...day("2026-10-18", 0)];
    expect(summarizeRidingTime(forecast, 15)).toEqual({
      rideableHours: 12,
      dayCount: 2,
      daylightHours: 24,
      rideableHoursPct: 50,
      estimatedDaylight: false,
    });
  });

  it("excludes windy nights and includes early daylight outside the old local-hour window", () => {
    const forecast = day("2026-10-17", 4).map((hour) => ({
      ...hour,
      windSpeedKts: hour.isDay ? hour.windSpeedKts : 25,
      gustSpeedKts: 26,
    }));
    expect(kiteableHoursPct(forecast, 15)).toBe(33);
    expect(groupForecastByDay(forecast)[0].daytime[0].time).toBe("2026-10-17T06:00");
  });

  it("scores a short winter day fully windy as 100%", () => {
    expect(kiteableHoursPct(day("2026-12-17", 4, 4), 15)).toBe(100);
    expect(kiteableHoursPct(day("2026-12-17", 12, 0), 15)).toBe(0);
  });

  it("preserves threshold and gust quality gates", () => {
    const forecast = day("2026-10-17", 8).map((hour, i) => ({
      ...hour,
      windSpeedKts: hour.isDay ? 13 : 5,
      gustSpeedKts: i === 6 ? 30 : 14,
    }));
    expect(kiteableHoursPct(forecast, 15)).toBe(0);
    // All 12 daylight hours at 13 kt; hour index 6 fails gust → 11/12 ≈ 92%
    expect(kiteableHoursPct(forecast, 12)).toBe(92);
    expect(summarizeRidingTime(forecast.slice(6, 10), 12).rideableHours).toBe(3);
  });

  it("uses the legacy local-hour approximation only when daylight metadata is missing", () => {
    const legacy = day("2026-10-17", 4).map((hour) => ({ ...hour, isDay: undefined }));
    const summary = summarizeRidingTime(legacy, 15);
    expect(summary.estimatedDaylight).toBe(true);
    // Fallback daylight window is local hours 8–18 inclusive (11 hours);
    // ridingHours=4 starts at 06:00 so only 08–09 overlap → 2 kiteable / 11 daylight.
    expect(summary.rideableHoursPct).toBe(18);
  });

  it("scores a partial day against observed daylight, not a fixed 8h target", () => {
    // Two daylight hours, both windy → 100% of available daylight.
    expect(kiteableHoursPct(day("2026-10-17", 8).slice(6, 8), 15)).toBe(100);
    expect(summarizeRidingTime([], 15).rideableHoursPct).toBe(0);
  });

  it("shares the same coverage between cards and spot summary over the supplied period", () => {
    const forecast = [...day("2026-10-17", 4), ...day("2026-10-18", 8)];
    expect(summarizeSpotPageWind(forecast, "kite", 15).rideableHoursPct).toBe(
      kiteableHoursPct(forecast, 15),
    );
  });

  it("lowers the threshold from 12 to 8 increases ride % on light wind", () => {
    const light = day("2026-10-17", 12).map((h) => ({
      ...h,
      windSpeedKts: h.isDay ? 9 : 3,
      gustSpeedKts: 10,
    }));
    expect(kiteableHoursPct(light, 12)).toBe(0);
    expect(kiteableHoursPct(light, 8)).toBe(100);
  });
});
