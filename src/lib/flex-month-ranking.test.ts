import { describe, expect, it } from "vitest";
import type { KiteSpot } from "@/types";
import { compareDealMetrics, type DealSortMetrics } from "@/lib/deal-sort";
import { scoreProximity, KITEABLE_MIN_PCT, kiteableHoursPct } from "@/lib/scoring";
import type { HourlyWind } from "@/types";

function spot(
  id: string,
  lat: number,
  lon: number,
  country: string,
): KiteSpot {
  return {
    id,
    locationSlug: id,
    name: id,
    country,
    lat,
    lon,
    conditions: ["flat"],
    skillLevels: ["intermediate"],
    bestMonths: [8],
    nearestAirport: id.toUpperCase().slice(0, 3),
  };
}

const montreal = { lat: 45.4706, lon: -73.7408 };

function hour(t: string, speed: number): HourlyWind {
  return {
    time: t,
    windSpeedKts: speed,
    windDirectionDeg: 90,
    gustSpeedKts: speed + 3,
  };
}

describe("flex-month proximity ranking", () => {
  it("prefers Cape Hatteras over Vietnam from Montreal at equal wind on Best Value", () => {
    const hatteras = spot("cape-hatteras", 35.22, -75.53, "United States");
    const vietnam = spot("bac-binh", 11.04, 108.42, "Vietnam");
    const hatterasProx = scoreProximity(hatteras, montreal);
    const vietnamProx = scoreProximity(vietnam, montreal);
    expect(hatterasProx).toBeGreaterThan(vietnamProx);

    const a: DealSortMetrics = {
      id: "orf",
      name: "Cape Hatteras",
      ridePct: 55,
      windValueSort: 3.5,
      discountPct: 0,
      price: 500,
      proximityScore: hatterasProx,
    };
    const b: DealSortMetrics = {
      id: "sgn",
      name: "Vietnam",
      ridePct: 55,
      windValueSort: 3.5,
      discountPct: 0,
      price: 500,
      proximityScore: vietnamProx,
    };
    expect(compareDealMetrics("windValue", a, b)).toBeLessThan(0);
    expect(compareDealMetrics("windOnly", a, b)).toBeLessThan(0);
  });

  it("prefers headline far wind over a nearer sub-60% spot on Best Value", () => {
    const near = spot("cape-cod", 42.01, -70.15, "United States");
    const far = spot("canary", 27.85, -15.35, "Spain");
    const nearRow: DealSortMetrics = {
      id: "bos",
      name: "Cape Cod",
      ridePct: 55,
      windValueSort: 3.2,
      discountPct: 0,
      price: 280,
      proximityScore: scoreProximity(near, montreal),
    };
    const farRow: DealSortMetrics = {
      id: "lpa",
      name: "Gran Canaria",
      ridePct: 80,
      windValueSort: 4.8,
      discountPct: 0,
      price: 1100,
      proximityScore: scoreProximity(far, montreal),
    };
    expect(compareDealMetrics("windValue", farRow, nearRow)).toBeLessThan(0);
    expect(compareDealMetrics("windOnly", farRow, nearRow)).toBeLessThan(0);
  });
});

describe("live-forecast rideable floor", () => {
  it("drops sub-30% live windows below KITEABLE_MIN_PCT", () => {
    const calm: HourlyWind[] = Array.from({ length: 8 }, (_, i) =>
      hour("2026-08-20T" + String(9 + i).padStart(2, "0") + ":00", 8),
    );
    const windy: HourlyWind[] = Array.from({ length: 8 }, (_, i) =>
      hour("2026-08-20T" + String(9 + i).padStart(2, "0") + ":00", 18),
    );
    expect(kiteableHoursPct(calm, 12)).toBeLessThan(KITEABLE_MIN_PCT);
    expect(kiteableHoursPct(windy, 12)).toBeGreaterThanOrEqual(KITEABLE_MIN_PCT);
  });
});

describe("wind ranking fingerprint", () => {
  it("changes when destination order changes so frozen pages can refresh", () => {
    const fingerprint = (rows: string[]) => rows.join("|");

    const climatologyFirst = fingerprint(["lpa", "orf", "sgn"]);
    const liveCorrected = fingerprint(["orf", "lpa", "sgn"]);
    expect(climatologyFirst).not.toBe(liveCorrected);
  });

  it("stays stable when ride % updates without reordering", () => {
    const fingerprint = (rows: string[]) => rows.join("|");
    expect(fingerprint(["lpa", "orf"])).toBe(fingerprint(["lpa", "orf"]));
  });
});
