import { describe, expect, it } from "vitest";
import type { HourlyWind, KiteSpot } from "@/types";
import { historicalRidingSummary, selectPeriodHourly } from "@/lib/trip-wind-period";
import { kiteableHoursPct } from "@/lib/scoring";

function day(date: string, speed: number): HourlyWind[] {
  return Array.from({ length: 8 }, (_, i) => ({
    time: date + "T" + String(9 + i).padStart(2, "0") + ":00",
    isDay: true,
    windSpeedKts: speed,
    gustSpeedKts: speed + 1,
    windDirectionDeg: 90,
  }));
}

describe("trip wind period", () => {
  it("excludes the windy return day from the trip's riding coverage", () => {
    const forecast = [...day("2026-10-17", 5), ...day("2026-10-18", 5), ...day("2026-10-19", 25)];
    const period = selectPeriodHourly(forecast, "2026-10-17", "2026-10-19");
    expect(period.periodHourly).toHaveLength(16);
    expect(kiteableHoursPct(period.periodHourly!, 15)).toBe(0);
    expect(period.historicalMonthIdx).toBeNull();
  });

  it("keeps a single departure date as a one-day selection", () => {
    const forecast = [...day("2026-10-17", 5), ...day("2026-10-18", 25)];
    expect(selectPeriodHourly(forecast, "2026-10-18", null).periodHourly).toEqual(day("2026-10-18", 25));
    expect(selectPeriodHourly(forecast, "2026-10-18", "2026-10-18").periodHourly).toEqual(day("2026-10-18", 25));
  });

  it("never substitutes near-term wind for a future trip with no forecast overlap", () => {
    const period = selectPeriodHourly(day("2026-10-17", 25), "2026-12-17", "2026-12-24");
    expect(period.periodHourly).toEqual([]);
    expect(period.historicalMonthIdx).toBe(11);
    const spot = {
      kiteableHoursByMonth: [8, 8, 8, 8, 8, 8, 8, 8, 8, 8, 8, 4],
      meanWindKtsByMonth: [25, 25, 25, 25, 25, 25, 25, 25, 25, 25, 25, 13],
    } as KiteSpot;
    expect(historicalRidingSummary(spot, period.historicalMonthIdx!)).toEqual({
      hoursPerDay: 4, avgWindKts: 13, rideableHoursPct: 50,
    });
  });

  it("keeps missing historical data unavailable instead of manufacturing live values", () => {
    expect(historicalRidingSummary({} as KiteSpot, 11)).toEqual({
      hoursPerDay: null, avgWindKts: null, rideableHoursPct: null,
    });
    expect(selectPeriodHourly(day("2026-10-17", 25), null, null).periodHourly).toBeUndefined();
  });
});
