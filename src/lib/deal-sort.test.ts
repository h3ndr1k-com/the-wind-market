import { describe, expect, it } from "vitest";
import {
  calculateBestValueScore,
  compareDealMetrics,
  fareAffordability01,
  HEADLINE_RIDE_PCT,
  rankBestValueTwoStage,
  rideableHoursPer100,
  type DealSortMetrics,
} from "./deal-sort";
import { getOriginRef } from "./origin-coords";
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
const london = { lat: 51.47, lon: -0.4543 };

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

describe("worldwide Best Value order", () => {
  const italySpot = spot("porto-pollo", 41.18, 9.32, "Italy");
  const tarifaSpot = spot("tarifa", 36.01, -5.6, "Spain");
  const vietnamSpot = spot("mui-ne", 11.04, 108.42, "Vietnam");
  const chileSpot = spot("rinconada", -32.83, -71.53, "Chile");
  const mexicoSpot = spot("los-barriles", 24.0, -110.0, "Mexico");
  const virginiaSpot = spot("virginia-beach", 36.85, -75.98, "United States");

  const catalog = (origin: { lat: number; lon: number }): DealSortMetrics[] => [
    row({
      id: "olb",
      name: "Italy",
      ridePct: 68,
      price: 180,
      proximityScore: scoreProximity(italySpot, origin),
    }),
    row({
      id: "tar",
      name: "Tarifa",
      ridePct: 80,
      price: 220,
      proximityScore: scoreProximity(tarifaSpot, origin),
    }),
    row({
      id: "sgn",
      name: "Vietnam",
      ridePct: 92,
      price: 1650,
      proximityScore: scoreProximity(vietnamSpot, origin),
    }),
    row({
      id: "scl",
      name: "Chile",
      ridePct: 90,
      price: 1100,
      proximityScore: scoreProximity(chileSpot, origin),
    }),
    row({
      id: "sjd",
      name: "Mexico",
      ridePct: 72,
      price: 520,
      proximityScore: scoreProximity(mexicoSpot, origin),
    }),
    row({
      id: "orf",
      name: "Virginia Beach",
      ridePct: 70,
      price: 370,
      proximityScore: scoreProximity(virginiaSpot, origin),
    }),
  ];

  it("orders LHR and JFK differently without dropping far spots", () => {
    const lhrIds = rankBestValueTwoStage(catalog(london), (r) => r).map((r) => r.id);
    const jfkIds = rankBestValueTwoStage(catalog(nyc), (r) => r).map((r) => r.id);
    expect(lhrIds).not.toEqual(jfkIds);
    expect(lhrIds).toEqual(expect.arrayContaining(["olb", "tar", "sgn", "scl", "sjd", "orf"]));
    expect(jfkIds).toEqual(expect.arrayContaining(["olb", "tar", "sgn", "scl", "sjd", "orf"]));
    expect(jfkIds[0]).not.toBe("olb");
  });

  it("does not lead LHR Best Value with Vietnam when Italy is closer and cheaper", () => {
    const ranked = rankBestValueTwoStage(catalog(london), (r) => r).map((r) => r.id);
    expect(["olb", "tar"]).toContain(ranked[0]);
    expect(ranked[0]).not.toBe("sgn");
    expect(ranked.indexOf("olb")).toBeLessThan(ranked.indexOf("sgn"));
    expect(ranked.indexOf("tar")).toBeLessThan(ranked.indexOf("sgn"));
  });

  it("keeps closer European wind ahead of Chile from LHR inside the same set", () => {
    const ranked = rankBestValueTwoStage(catalog(london), (r) => r).map((r) => r.id);
    expect(ranked.indexOf("olb")).toBeLessThan(ranked.indexOf("scl"));
    expect(ranked.indexOf("tar")).toBeLessThan(ranked.indexOf("scl"));
    expect(ranked).toContain("scl");
  });

  it("keeps Vietnam in the set when climatology listed it first", () => {
    const windFirst = [...catalog(london)].sort((a, b) => b.ridePct - a.ridePct);
    expect(windFirst[0]?.id).toBe("sgn");
    const ranked = rankBestValueTwoStage(windFirst, (r) => r).map((r) => r.id);
    expect(ranked).toContain("sgn");
    expect(["olb", "tar"]).toContain(ranked[0]);
  });

  it("ranks a 52% nearby spot below headline Caribbean and Cape Verde wind", () => {
    const madeleine = row({
      id: "yzd",
      name: "Iles de la Madeleine",
      ridePct: 52,
      price: 400,
      proximityScore: 40,
    });
    const belize = row({
      id: "bze",
      name: "Belize",
      ridePct: 68,
      price: 900,
      proximityScore: 12,
    });
    const capeVerde = row({
      id: "sid",
      name: "Cape Verde",
      ridePct: 80,
      price: 700,
      proximityScore: 18,
    });
    const ranked = rankBestValueTwoStage(
      [madeleine, belize, capeVerde],
      (r) => r,
    ).map((r) => r.id);
    expect(ranked.indexOf("yzd")).toBeGreaterThan(ranked.indexOf("bze"));
    expect(ranked.indexOf("yzd")).toBeGreaterThan(ranked.indexOf("sid"));
    expect(ranked[ranked.length - 1]).toBe("yzd");
  });

  it("never lets 58% outrank 62% on proximity alone", () => {
    expect(HEADLINE_RIDE_PCT).toBe(60);
    const near = row({ id: "near", ridePct: 58, price: 300, proximityScore: 95 });
    const far = row({ id: "far", ridePct: 62, price: 1400, proximityScore: 8 });
    expect(compareDealMetrics("windValue", far, near)).toBeLessThan(0);
  });

  it("ranks a far cheap windy Sri Lanka trip above nearby 52% Canada", () => {
    const canada = row({
      id: "yzd",
      name: "Iles de la Madeleine",
      ridePct: 52,
      price: 350,
      proximityScore: 45,
    });
    const sriLanka = row({
      id: "cmb",
      name: "Kalpitiya",
      ridePct: 85,
      price: 450,
      proximityScore: 5,
    });
    expect(compareDealMetrics("windValue", sriLanka, canada)).toBeLessThan(0);
  });
});

describe("Berlin origin", () => {
  it("resolves BER to Brandenburg coordinates", () => {
    const ber = getOriginRef("BER");
    expect(ber).toEqual({ iata: "BER", lat: 52.3667, lon: 13.5033 });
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
