import { describe, expect, it } from "vitest";
import {
  formatCurrencyAmount,
  usesAmbiguousDollarSymbol,
} from "./currencies";

describe("usesAmbiguousDollarSymbol", () => {
  it("flags CAD/AUD/NZD and related dollar currencies", () => {
    expect(usesAmbiguousDollarSymbol("CAD")).toBe(true);
    expect(usesAmbiguousDollarSymbol("aud")).toBe(true);
    expect(usesAmbiguousDollarSymbol("NZD")).toBe(true);
    expect(usesAmbiguousDollarSymbol("MXN")).toBe(true);
  });

  it("leaves USD/EUR/GBP on the Intl path", () => {
    expect(usesAmbiguousDollarSymbol("USD")).toBe(false);
    expect(usesAmbiguousDollarSymbol("EUR")).toBe(false);
    expect(usesAmbiguousDollarSymbol("GBP")).toBe(false);
  });
});

describe("formatCurrencyAmount", () => {
  it("prefixes ambiguous dollar currencies as CODE $amount (nbsp, no wrap)", () => {
    expect(formatCurrencyAmount(350, "CAD")).toBe("CAD\u00A0$350");
    expect(formatCurrencyAmount(430.4, "AUD")).toBe("AUD\u00A0$430");
    expect(formatCurrencyAmount(1200, "NZD")).toMatch(/^NZD\u00A0\$1[,.]?200$/);
    // Ordinary space would allow "CAD" / "$N" to split across lines in the card.
    expect(formatCurrencyAmount(663, "CAD")).not.toMatch(/CAD \$/);
  });

  it("keeps EUR and USD on Intl (no forced CODE prefix)", () => {
    const eur = formatCurrencyAmount(278, "EUR");
    expect(eur).toMatch(/278/);
    expect(eur).not.toMatch(/^EUR /);
    const usd = formatCurrencyAmount(350, "USD");
    expect(usd).toMatch(/350/);
    expect(usd).not.toMatch(/^USD /);
  });
});
