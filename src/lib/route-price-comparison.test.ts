import { describe, expect, it } from "vitest";
import {
  routePriceComparison,
  typicalPriceUnavailableReason,
} from "./route-price-comparison";

describe("routePriceComparison", () => {
  it("compares against the observed median with the correct denominator", () => {
    expect(routePriceComparison({ amount: 1500, median90d: 2000, sampleCount: 3 }))
      .toEqual({ typicalAmount: 2000, label: "25% below typical", trusted: true });
    expect(routePriceComparison({ amount: 2500, median90d: 2000, sampleCount: 3 })?.label)
      .toBe("25% above typical");
    expect(routePriceComparison({ amount: 2000, median90d: 2000, sampleCount: 3 })?.label)
      .toBe("At typical price");
  });

  it("is unchanged when both amounts convert to another currency", () => {
    expect(routePriceComparison({ amount: 150, median90d: 200, sampleCount: 5 })?.label)
      .toBe(routePriceComparison({ amount: 210, median90d: 280, sampleCount: 5 })?.label);
  });

  it("still shows typical amount with limited history (sampleCount < 3)", () => {
    expect(routePriceComparison({ amount: 150, median90d: 200, sampleCount: 2 }))
      .toEqual({
        typicalAmount: 200,
        label: "Limited price history",
        trusted: false,
      });
    expect(routePriceComparison({ amount: 150, median90d: 200, sampleCount: 0 }))
      .toEqual({
        typicalAmount: 200,
        label: "Limited price history",
        trusted: false,
      });
  });

  it("requires a valid median and current quote", () => {
    for (const overrides of [
      { isMock: true },
      { median90d: null },
      { median90d: 0 },
      { median90d: Infinity },
      { amount: 0 },
      { amount: NaN },
    ]) {
      expect(routePriceComparison({ amount: 150, median90d: 200, sampleCount: 3, ...overrides })).toBeNull();
    }
    expect(routePriceComparison({ amount: 150 })).toBeNull();
  });

  it("does not describe a small difference as zero percent", () => {
    expect(routePriceComparison({ amount: 1999, median90d: 2000, sampleCount: 3 })?.label)
      .toBe("<1% below typical");
  });
});

describe("typicalPriceUnavailableReason", () => {
  it("explains mock vs missing median", () => {
    expect(typicalPriceUnavailableReason({ isMock: true }))
      .toBe("Sample fare · no typical baseline");
    expect(typicalPriceUnavailableReason({ median90d: null }))
      .toBe("No typical price yet for this route");
  });
});
