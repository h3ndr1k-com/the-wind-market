import { describe, expect, it } from "vitest";
import { formatCurrencyAmount } from "./currencies";
import { rateFromFxTable } from "./fx-math";

/**
 * Mirrors DestinationCard estimate rendering: modeled USD fare → trip FX →
 * formatCurrencyAmount. Local mock/Duffel paths rarely show EST. chips;
 * this locks the conversion contract for Montreal CAD / Berlin EUR.
 */
describe("estimate display currency", () => {
  const table = {
    base: "EUR",
    rates: { USD: 1.1225, CAD: 1.5798, AUD: 1.6068 },
  };

  it("converts a USD model estimate to CAD $ labeling", () => {
    const estimateUsd = 350;
    const rate = rateFromFxTable("USD", "CAD", table)!;
    const label = formatCurrencyAmount(estimateUsd * rate, "CAD");
    expect(label).toMatch(/^CAD\u00A0\$/);
    expect(label).not.toMatch(/US\$/);
    expect(label).not.toBe("$350");
  });

  it("converts a USD model estimate to EUR without a USD prefix", () => {
    const estimateUsd = 430;
    const rate = rateFromFxTable("USD", "EUR", table)!;
    const label = formatCurrencyAmount(estimateUsd * rate, "EUR");
    expect(label).toMatch(/€|EUR/);
    expect(label).not.toMatch(/US\$/);
  });
});
