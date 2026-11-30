import { describe, it, expect } from "vitest";
import { blendForecastWithClimatology } from "./scoring";
import { climatologyRideablePct } from "./climatology-pct";
import type { HourlyWind, KiteSpot, RankedSpot } from "@/types";

const spot = (id: string, hours: number[], extra: Partial<KiteSpot> = {}): KiteSpot =>
  ({
    id,
    name: id,
    country: "Nicaragua",
    lat: 11.4,
    lon: -85.8,
    conditions: [],
    skillLevels: [],
    bestMonths: [],
    nearestAirport: "MGA",
    locationSlug: id,
    kiteableHoursByMonth: hours,
    meanWindKtsByMonth: hours.map(() => 15),
    ...extra,
  }) as KiteSpot;

const hourly = (dates: string[]): HourlyWind[] =>
  dates.flatMap((d) =>
    [10, 12, 14].map((h) => ({
      time: `${d}T${String(h).padStart(2, "0")}:00`,
      windSpeedKts: 18,
      windGustKts: 22,
      windDirection: 60,
    })) as unknown as HourlyWind[],
  );

const ranked = (s: KiteSpot, forecastDates: string[], livePct: number): RankedSpot => ({
  spot: s,
  windScore: 80,
  proximityScore: 0,
  compositeScore: 60,
  avgWindSpeedKts: 18,
  peakWindSpeedKts: 24,
  dominantDirection: 60,
  forecast: hourly(forecastDates),
  totalDays: forecastDays(forecastDates),
  kiteableDays: forecastDates.length,
  kiteableDaysPct: livePct,
});
const forecastDays = (d: string[]) => d.length;

const DEC = 11;
const hoursDec = (h: number) => Array.from({ length: 12 }, (_, i) => (i === DEC ? h : 1));
const window = (a: string, b: string) => [new Date(`${a}T00:00:00`), new Date(`${b}T00:00:00`)] as const;

describe("blendForecastWithClimatology", () => {
  it("leaves a fully forecast-covered trip unchanged", () => {
    const dates = ["2026-12-01", "2026-12-02", "2026-12-03"];
    const r = ranked(spot("a", hoursDec(5)), dates, 70);
    const [start, end] = window("2026-12-01", "2026-12-03");
    const [out] = blendForecastWithClimatology([r], start, end, null);
    expect(out.kiteableDaysPct).toBe(70);
    expect(out.totalDays).toBe(3);
    expect(out.typicalDays).toBeUndefined();
  });

  it("fills days past the forecast with that month's typical wind (day-weighted)", () => {
    // Forecast covers Dec 1-3 at 70%; Dec 4-7 typical: 5 h/day = 50%.
    const r = ranked(spot("a", hoursDec(5)), ["2026-12-01", "2026-12-02", "2026-12-03"], 70);
    const [start, end] = window("2026-12-01", "2026-12-07");
    const [out] = blendForecastWithClimatology([r], start, end, null);
    expect(out.typicalDays).toBe(4);
    expect(out.totalDays).toBe(7);
    expect(out.kiteableDaysPct).toBe(Math.round((70 * 3 + climatologyRideablePct(5) * 4) / 7));
    expect(out.tripScore).toBe(out.kiteableDaysPct);
  });

  it("ranks a trip with zero forecast days on typical wind alone", () => {
    const r = ranked(spot("a", hoursDec(4)), [], 0);
    r.totalDays = 0;
    const [start, end] = window("2026-12-04", "2026-12-10");
    const [out] = blendForecastWithClimatology([r], start, end, null);
    expect(out.typicalDays).toBe(7);
    expect(out.kiteableDaysPct).toBe(climatologyRideablePct(4));
  });

  it("uses each day's own month when the trip spans two months", () => {
    const hours = Array.from({ length: 12 }, (_, i) => (i === 11 ? 6 : i === 0 ? 2 : 0));
    const r = ranked(spot("a", hours), [], 0);
    r.totalDays = 0;
    const [start, end] = window("2026-12-30", "2027-01-02"); // 2 Dec + 2 Jan days
    const [out] = blendForecastWithClimatology([r], start, end, null);
    expect(out.kiteableDaysPct).toBe(
      Math.round((2 * climatologyRideablePct(6) + 2 * climatologyRideablePct(2)) / 4),
    );
  });

  it("keeps forecast-only ranking for a spot without climatology", () => {
    const r = ranked(spot("a", [], { kiteableHoursByMonth: undefined }), ["2026-12-01"], 40);
    const [start, end] = window("2026-12-01", "2026-12-05");
    const [out] = blendForecastWithClimatology([r], start, end, null);
    expect(out.kiteableDaysPct).toBe(40);
    expect(out.typicalDays).toBeUndefined();
  });

  it("re-sorts by the blended trip score", () => {
    // Calm forecast day, very windy typical rest  vs  windy forecast day, calm rest.
    const a = ranked(spot("a", hoursDec(8)), ["2026-12-03"], 10);
    const b = ranked(spot("b", hoursDec(0.5)), ["2026-12-03"], 90);
    const [start, end] = window("2026-12-03", "2026-12-09");
    const out = blendForecastWithClimatology([b, a], start, end, null);
    expect(out.map((r) => r.spot.id)).toEqual(["a", "b"]);
  });
});

describe("trip temperature", () => {
  it("sets tripAirTempC from forecast days and typical days", () => {
    const r = ranked(spot("a", hoursDec(5)), ["2026-12-01"], 70);
    r.forecast = r.forecast.map((h) => ({ ...h, temperatureC: 30 }));
    const [start, end] = window("2026-12-01", "2026-12-02");
    const [out] = blendForecastWithClimatology([r], start, end, null);
    // Dec 1 forecast 30 °C; Dec 2 typical for lat 11.4 (tropics ≈ 30 °C).
    expect(out.tripAirTempC).toBeGreaterThan(25);
  });
});
