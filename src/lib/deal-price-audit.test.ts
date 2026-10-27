import { describe, expect, it } from "vitest";
import { mismatchPct, pickCheapestQuote, rowFromQuotes, summarizeAudit } from "./deal-price-audit";
import { OVERPRICING_FIXTURES } from "./__fixtures__/yul-overpricing";

describe("deal-price-audit", () => {
  it("picks the cheapest airport quote regardless of stops", () => {
    const best = pickCheapestQuote([
      { airport: "XRY", amount: 4733.79, currency: "CAD", outboundStops: 2 },
      { airport: "XRY", amount: 1700, currency: "CAD", outboundStops: 3 },
    ]);
    expect(best?.amount).toBe(1700);
  });

  it("flags the Tarifa / Cape Verde / Puerto Madryn card-vs-check gaps as mismatches", () => {
    const rows = OVERPRICING_FIXTURES.map((f) =>
      rowFromQuotes({
        destId: f.destination,
        destName: f.label,
        country: "fixture",
        airports: [f.destination],
        cardQuotes: [
          { airport: f.destination, amount: parseFloat(f.duffel.amount) * 1.4, currency: "CAD" },
        ],
        checkQuotes: [
          { airport: f.destination, amount: f.expectedUsd * 1.4, currency: "CAD" },
        ],
      }),
    );
    const summary = summarizeAudit(rows, 5);
    expect(summary.mismatches).toBe(3);
    expect(summary.noFlight).toBe(0);
    expect(rows.every((r) => (r.mismatchPct ?? 0) > 20)).toBe(true);
  });

  it("lists a UK-style no-flight destination instead of treating an estimate as a fare", () => {
    const row = rowFromQuotes({
      destId: "nqy",
      destName: "Newquay",
      country: "United Kingdom",
      airports: ["NQY"],
      cardQuotes: [{ airport: "NQY", amount: null, currency: "CAD", reason: "no_results" }],
      checkQuotes: [{ airport: "NQY", amount: null, currency: "CAD", reason: "no_results" }],
    });
    expect(row.noFlight).toBe(true);
    expect(row.mismatchPct).toBeNull();
    expect(summarizeAudit([row]).noFlight).toBe(1);
  });

  it("does not treat a small FX-rounding gap as a mismatch", () => {
    expect(mismatchPct(1700, 1705)).toBeLessThan(5);
  });
});
