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
  it("ranks Cape Hatteras closer than Vietnam from Montreal at equal wind", () => {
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

  it("prefers higher ridePct over proximity when wind differs materially", () => {
    const near = spot("cape-cod", 42.01, -70.15, "United States");
    const far = spot("canary", 27.85, -15.35, "Spain");
    const nearRow: DealSortMetrics = {
      id: "bos",
      name: "Cape Cod",
      ridePct: 40,
      windValueSort: 2.8,
      discountPct: 0,
      price: 400,
      proximityScore: scoreProximity(near, montreal),
    };
    const farRow: DealSortMetrics = {
      id: "lpa",
      name: "Gran Canaria",
      ridePct: 65,
      windValueSort: 4.1,
      discountPct: 0,
      price: 900,
      proximityScore: scoreProximity(far, montreal),
    };
    expect(compareDealMetrics("windValue", nearRow, farRow)).toBeGreaterThan(0);
  });
});

describe("live-forecast rideable floor", () => {
  it("drops sub-30% live windows below KITEABLE_MIN_PCT", () => {
    const calm: HourlyWind[] = Array.from({ length: 10 }, (_, i) =>
      hour(`2026-08-2${i}T10:00`, 8),
    );
    const windy: HourlyWind[] = Array.from({ length: 10 }, (_, i) =>
      hour(`2026-08-2${i}T10:00`, 18),
    );
    expect(kiteableHoursPct(calm, 12)).toBeLessThan(KITEABLE_MIN_PCT);
    expect(kiteableHoursPct(windy, 12)).toBeGreaterThanOrEqual(KITEABLE_MIN_PCT);
  });
});

describe("wind ranking fingerprint", () => {
  it("changes when live ridePct updates so frozen pages can refresh", () => {
    const fingerprint = (
      rows: Array<{ id: string; ridePct: number }>,
    ) =>
      rows
        .map((r) => `${r.id}:${Math.round(r.ridePct)}`)
        .join("|");

    const climatologyFirst = fingerprint([
      { id: "lpa", ridePct: 82 },
      { id: "orf", ridePct: 55 },
    ]);
    const liveCorrected = fingerprint([
      { id: "lpa", ridePct: 10 },
      { id: "orf", ridePct: 58 },
    ]);
    expect(climatologyFirst).not.toBe(liveCorrected);
  });
});
