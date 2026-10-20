import { describe, expect, it } from "vitest";
import { routePriceComparison } from "./route-price-comparison";

describe("routePriceComparison", () => {
  it("compares against the observed median with the correct denominator", () => {
    expect(routePriceComparison({ amount: 1500, median90d: 2000, sampleCount: 3 }))
      .toEqual({
        typicalAmount: 2000,
        label: "25% below typical",
        prefix: "Typical observed route price",
      });
    expect(routePriceComparison({ amount: 2500, median90d: 2000, sampleCount: 3 })?.label)
      .toBe("25% above typical");
    expect(routePriceComparison({ amount: 2000, median90d: 2000, sampleCount: 3 })?.label)
      .toBe("At typical price");
  });

  it("is unchanged when both amounts convert to another currency", () => {
    expect(routePriceComparison({ amount: 150, median90d: 200, sampleCount: 5 })?.label)
      .toBe(routePriceComparison({ amount: 210, median90d: 280, sampleCount: 5 })?.label);
  });

  it("allows mock sample fares when a modeled typical exists", () => {
    expect(
      routePriceComparison({
        amount: 350,
        median90d: 400,
        isMock: true,
        typicalSource: "estimate",
      })?.prefix,
    ).toBe("Typical route price (estimated)");
  });

  it("requires enough real history and a valid current quote", () => {
    for (const overrides of [
      { isMock: true }, { sampleCount: 2 }, { sampleCount: NaN },
      { median90d: null }, { median90d: 0 }, { median90d: Infinity },
      { amount: 0 }, { amount: NaN },
    ]) {
      expect(routePriceComparison({ amount: 150, median90d: 200, sampleCount: 3, ...overrides })).toBeNull();
    }
    expect(routePriceComparison({ amount: 150 })).toBeNull();
  });

  it("does not describe a small difference as zero percent", () => {
    expect(routePriceComparison({ amount: 1999, median90d: 2000, sampleCount: 3 })?.label)
      .toBe("<1% below typical");
  });

  it("accepts Travelpayouts baseline without history samples", () => {
    expect(
      routePriceComparison({
        amount: 150,
        median90d: 200,
        sampleCount: 0,
        typicalSource: "baseline",
      })?.prefix,
    ).toBe("Typical route price (market data)");
  });

  it("accepts distance estimate typicals", () => {
    expect(
      routePriceComparison({
        amount: 400,
        median90d: 500,
        typicalSource: "estimate",
      })?.prefix,
    ).toBe("Typical route price (estimated)");
  });
});
