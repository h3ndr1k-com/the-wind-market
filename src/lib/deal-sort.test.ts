import { describe, expect, it } from "vitest";
import { compareDealMetrics, rideableHoursPer100, type DealSortMetrics } from "./deal-sort";

const row = (over: Partial<DealSortMetrics> = {}): DealSortMetrics => ({
  id: "a",
  name: "Aruba",
  ridePct: 70,
  windValueSort: 3.5,
  discountPct: 0,
  price: 700,
  ...over,
});

describe("rideableHoursPer100 (API-only helper)", () => {
  it("returns a literal rideable-hours-per-100 value", () => {
    expect(rideableHoursPer100({ ridePct: 70, tripDays: 7, price: 700 })).toBeCloseTo(7);
  });

  it("does not invent a value without a usable price", () => {
    expect(rideableHoursPer100({ ridePct: 70, tripDays: 7, price: null })).toBeNull();
    expect(rideableHoursPer100({ ridePct: 70, tripDays: 7, price: 0 })).toBeNull();
  });
});

describe("compareDealMetrics", () => {
  it("sorts Most Wind by riding percentage", () => {
    expect(compareDealMetrics("windOnly", row(), row({ id: "b", ridePct: 80 }))).toBeGreaterThan(0);
  });

  it("sorts Best Value by the wind-value star, NOT absolute price", () => {
    // Higher windValueSort wins even when its flight is more expensive — the
    // whole point of the change (windy Aruba beats a cheap mediocre spot).
    const windyExpensive = row({ id: "aruba", windValueSort: 4.2, price: 1200 });
    const cheapMediocre = row({ id: "cheap", windValueSort: 2.1, price: 300 });
    expect(compareDealMetrics("windValue", windyExpensive, cheapMediocre)).toBeLessThan(0);
  });

  it("puts real fares before unavailable routes in price-dependent modes", () => {
    const unavailablePerfectWind = row({ id: "missing", ridePct: 100, windValueSort: 5, price: null });
    const quotedWindy = row({ id: "quoted", ridePct: 80, windValueSort: 3.8, price: 900 });
    expect(compareDealMetrics("windValue", unavailablePerfectWind, quotedWindy)).toBeGreaterThan(0);
    expect(compareDealMetrics("bestPrice", unavailablePerfectWind, quotedWindy)).toBeGreaterThan(0);
    // Most Wind remains literal and price-independent.
    expect(compareDealMetrics("windOnly", unavailablePerfectWind, quotedWindy)).toBeLessThan(0);
  });

  it("sorts Best Deals by discount off the route's own typical, not absolute price", () => {
    // The bigger discount wins even if its absolute fare is higher.
    const bigDealPricey = row({ id: "deal", discountPct: 30, price: 900 });
    const noDealCheap = row({ id: "cheap", discountPct: 0, price: 300 });
    expect(compareDealMetrics("bestPrice", bigDealPricey, noDealCheap)).toBeLessThan(0);
    // Ties on discount fall back to wind value.
    const a = row({ id: "a", discountPct: 10, windValueSort: 4 });
    const b = row({ id: "b", discountPct: 10, windValueSort: 2 });
    expect(compareDealMetrics("bestPrice", a, b)).toBeLessThan(0);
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
