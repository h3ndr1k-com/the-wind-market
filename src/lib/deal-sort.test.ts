import { describe, expect, it } from "vitest";
import { compareDealMetrics, rideableHoursPer100, type DealSortMetrics } from "./deal-sort";

const row = (over: Partial<DealSortMetrics> = {}): DealSortMetrics => ({
  id: "a",
  name: "Aruba",
  ridePct: 70,
  tripDays: 7,
  price: 700,
  ...over,
});

describe("rideableHoursPer100", () => {
  it("returns a literal rideable-hours-per-100 value", () => {
    expect(rideableHoursPer100(row())).toBeCloseTo(7);
  });

  it("does not invent a value without a usable price", () => {
    expect(rideableHoursPer100(row({ price: null }))).toBeNull();
    expect(rideableHoursPer100(row({ price: 0 }))).toBeNull();
  });
});

describe("compareDealMetrics", () => {
  it("sorts most wind by riding percentage", () => {
    expect(compareDealMetrics("windOnly", row(), row({ id: "b", ridePct: 80 }))).toBeGreaterThan(0);
  });

  it("sorts lowest fare literally and sinks unknown fares", () => {
    expect(compareDealMetrics("bestPrice", row({ price: 500 }), row({ id: "b", price: 600 }))).toBeLessThan(0);
    expect(compareDealMetrics("bestPrice", row({ price: null }), row({ id: "b", price: 600 }))).toBeGreaterThan(0);
  });

  it("sorts best value by literal hours per 100 and sinks unknown fares", () => {
    expect(compareDealMetrics("windValue", row({ price: 500 }), row({ id: "b", price: 900 }))).toBeLessThan(0);
    expect(compareDealMetrics("windValue", row({ price: null }), row({ id: "b", price: 900 }))).toBeGreaterThan(0);
  });

  it("uses wind, price, and name as deterministic ties", () => {
    const a = row({ name: "Aruba", price: 500 });
    const b = row({ id: "b", name: "Bonaire", price: 500 });
    expect(compareDealMetrics("windOnly", a, b)).toBeLessThan(0);
  });
});
