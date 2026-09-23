import { describe, expect, it } from "vitest";
import {
  calculateBestValueScore,
  compareDealMetrics,
  fareAffordability01,
  rideableHoursPer100,
  type DealSortMetrics,
} from "./deal-sort";
import { scoreProximity } from "./scoring";
import type { KiteSpot } from "@/types";

const row = (over: Partial<DealSortMetrics> = {}): DealSortMetrics => ({
  id: "a",
  name: "Aruba",
  ridePct: 70,
  windValueSort: 3.5,
  discountPct: 0,
  price: 700,
  ...over,
});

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

const nyc = { lat: 40.6413, lon: -73.7781 };

describe("rideableHoursPer100 (API-only helper)", () => {
  it("returns a literal rideable-hours-per-100 value", () => {
    expect(rideableHoursPer100({ ridePct: 70, tripDays: 7, price: 700 })).toBeCloseTo(7);
  });

  it("does not invent a value without a usable price", () => {
    expect(rideableHoursPer100({ ridePct: 70, tripDays: 7, price: null })).toBeNull();
    expect(rideableHoursPer100({ ridePct: 70, tripDays: 7, price: 0 })).toBeNull();
  });
});

describe("fareAffordability01", () => {
  it("scores cheap fares higher than long-haul fares", () => {
    expect(fareAffordability01(250)).toBeGreaterThan(fareAffordability01(520));
    expect(fareAffordability01(520)).toBeGreaterThan(fareAffordability01(900));
    expect(fareAffordability01(900)).toBeGreaterThan(fareAffordability01(1750));
  });
});

describe("calculateBestValueScore", () => {
  it("mixes proximity, wind, and cheap fare from NYC so Vietnam does not beat nearer spots", () => {
    const vietnam = calculateBestValueScore({
      ridePct: 92,
      price: 1750,
      proximityScore: scoreProximity(spot("vietnam", 11.04, 108.42, "Vietnam"), nyc),
    });
    const mexico = calculateBestValueScore({
      ridePct: 70,
      price: 520,
      proximityScore: scoreProximity(spot("mexico", 24.0, -110.0, "Mexico"), nyc),
    });
    const ecuador = calculateBestValueScore({
      ridePct: 78,
      price: 780,
      proximityScore: scoreProximity(spot("ecuador", -2.2, -80.97, "Ecuador"), nyc),
    });
    expect(mexico).toBeGreaterThan(vietnam);
    expect(ecuador).toBeGreaterThan(vietnam);
    expect(mexico).toBeGreaterThan(ecuador);
  });

  it("lets a cheap, very windy far spot beat a nearby calm one", () => {
    const farBargain = calculateBestValueScore({
      ridePct: 95,
      price: 220,
      proximityScore: 8,
    });
    const nearbyCalm = calculateBestValueScore({
      ridePct: 32,
      price: 700,
      proximityScore: 70,
    });
    expect(farBargain).toBeGreaterThan(nearbyCalm);
  });

  it("renormalizes when fare is missing instead of treating it as free", () => {
    const withFare = calculateBestValueScore({
      ridePct: 70,
      price: 500,
      proximityScore: 80,
    });
    const noFare = calculateBestValueScore({
      ridePct: 70,
      price: null,
      proximityScore: 80,
    });
    expect(Number.isFinite(noFare)).toBe(true);
    expect(noFare).not.toBe(withFare);
  });
});

describe("compareDealMetrics", () => {
  it("sorts Most Wind by riding percentage", () => {
    expect(compareDealMetrics("windOnly", row(), row({ id: "b", ridePct: 80 }))).toBeGreaterThan(0);
  });

  it("sorts Best Deals by cheapest absolute fare first", () => {
    const priceyDeal = row({ id: "deal", discountPct: 40, price: 900 });
    const cheap = row({ id: "cheap", discountPct: 0, price: 300 });
    expect(compareDealMetrics("bestPrice", cheap, priceyDeal)).toBeLessThan(0);
  });

  it("puts real fares before unavailable routes in price-dependent modes", () => {
    const unavailablePerfectWind = row({ id: "missing", ridePct: 100, windValueSort: 5, price: null });
    const quotedWindy = row({ id: "quoted", ridePct: 80, windValueSort: 3.8, price: 900 });
    expect(compareDealMetrics("windValue", unavailablePerfectWind, quotedWindy)).toBeGreaterThan(0);
    expect(compareDealMetrics("bestPrice", unavailablePerfectWind, quotedWindy)).toBeGreaterThan(0);
    // Most Wind remains literal and price-independent.
    expect(compareDealMetrics("windOnly", unavailablePerfectWind, quotedWindy)).toBeLessThan(0);
  });

  it("ranks Best Value from NYC with Mexico/Ecuador above Vietnam despite Vietnam's wind", () => {
    const vietnam: DealSortMetrics = {
      id: "sgn",
      name: "Vietnam",
      ridePct: 92,
      windValueSort: 5,
      discountPct: 0,
      price: 1750,
      proximityScore: scoreProximity(spot("vietnam", 11.04, 108.42, "Vietnam"), nyc),
    };
    const mexico: DealSortMetrics = {
      id: "sjd",
      name: "Mexico",
      ridePct: 70,
      windValueSort: 4.2,
      discountPct: 0,
      price: 520,
      proximityScore: scoreProximity(spot("mexico", 24.0, -110.0, "Mexico"), nyc),
    };
    const ecuador: DealSortMetrics = {
      id: "gye",
      name: "Ecuador",
      ridePct: 78,
      windValueSort: 4.6,
      discountPct: 0,
      price: 780,
      proximityScore: scoreProximity(spot("ecuador", -2.2, -80.97, "Ecuador"), nyc),
    };
    expect(compareDealMetrics("windValue", mexico, vietnam)).toBeLessThan(0);
    expect(compareDealMetrics("windValue", ecuador, vietnam)).toBeLessThan(0);
    expect(compareDealMetrics("windOnly", vietnam, mexico)).toBeLessThan(0);
    expect(compareDealMetrics("bestPrice", mexico, ecuador)).toBeLessThan(0);
    expect(compareDealMetrics("bestPrice", ecuador, vietnam)).toBeLessThan(0);
  });

  it("uses wind, proximity, price, and name as deterministic ties", () => {
    const a = row({ name: "Aruba", price: 500, proximityScore: 80 });
    const b = row({ id: "b", name: "Bonaire", price: 500, proximityScore: 40 });
    expect(compareDealMetrics("windOnly", a, b)).toBeLessThan(0);
  });

  it("breaks equal ridePct ties by proximity when origin is known", () => {
    const closer = row({ id: "near", proximityScore: 90 });
    const farther = row({ id: "far", proximityScore: 20 });
    expect(compareDealMetrics("windOnly", closer, farther)).toBeLessThan(0);
  });
});
