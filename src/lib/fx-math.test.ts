import { describe, expect, it } from "vitest";
import { rateFromFxTable } from "./fx-math";

const TABLE = {
  base: "EUR",
  rates: { USD: 1.12, CAD: 1.58, AUD: 1.7 },
};

describe("rateFromFxTable", () => {
  it("returns 1 for identical currencies", () => {
    expect(rateFromFxTable("CAD", "CAD", TABLE)).toBe(1);
  });

  it("cross-rates USD → CAD via EUR base", () => {
    const rate = rateFromFxTable("USD", "CAD", TABLE);
    expect(rate).not.toBeNull();
    // CAD per USD = (1/USD) * CAD = 1.58 / 1.12
    expect(rate!).toBeCloseTo(1.58 / 1.12, 5);
  });

  it("returns null when a currency is missing", () => {
    expect(rateFromFxTable("USD", "AED", TABLE)).toBeNull();
  });
});
