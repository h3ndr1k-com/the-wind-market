import { describe, expect, it } from "vitest";
import { flightsEmptyStateCopy } from "./flights-preview-copy";

describe("flightsEmptyStateCopy", () => {
  it("does not use em dashes", () => {
    for (const reason of [null, "no_results", "unreliable_quote", "rate_limited", "api_error"]) {
      const copy = flightsEmptyStateCopy(reason);
      expect(copy.title).not.toMatch(/\u2014|\u2013/);
      expect(copy.body).not.toMatch(/\u2014|\u2013/);
    }
  });

  it("explains an unreliable outlier instead of pretending there is no flight", () => {
    const copy = flightsEmptyStateCopy("unreliable_quote");
    expect(copy.title).toMatch(/unreliable/i);
    expect(copy.body).toMatch(/Skyscanner/);
  });

  it("keeps the no-flight message when the quote path found nothing", () => {
    expect(flightsEmptyStateCopy("no_results").title).toBe("No flights found for these dates.");
  });
});
