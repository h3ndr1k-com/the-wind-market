import { describe, expect, it } from "vitest";
import {
  flightsEmptyStateCopy,
  flightsFareSourceStatusCopy,
  isFlightsPreviewAwaitingLiveUpgrade,
} from "./flights-preview-copy";

const forbiddenFareSourceStatus = [
  /fresher live quote/i,
  /showing the fare from/i,
  /find deals while we check/i,
  /checking latest fare/i,
  /checking for a fresher/i,
  /fare from deals/i,
];

describe("flightsFareSourceStatusCopy", () => {
  it("never returns fare-source or fresher-quote copy in any Check flight state", () => {
    const states = [
      { awaitingLiveUpgrade: true, liveDegraded: true },
      { awaitingLiveUpgrade: true, liveDegraded: false },
      { awaitingLiveUpgrade: false, liveDegraded: true },
      { awaitingLiveUpgrade: false, liveDegraded: false },
    ];
    for (const state of states) {
      const copy = flightsFareSourceStatusCopy(state);
      expect(copy).toBeNull();
    }
  });
});

describe("isFlightsPreviewAwaitingLiveUpgrade", () => {
  it("is true only while a deals handoff is on screen and live is still loading", () => {
    expect(
      isFlightsPreviewAwaitingLiveUpgrade({
        loading: true,
        hasQuotedHandoff: true,
        liveCurrency: null,
        tripCurrency: "CAD",
      }),
    ).toBe(true);
    expect(
      isFlightsPreviewAwaitingLiveUpgrade({
        loading: true,
        hasQuotedHandoff: true,
        liveCurrency: "USD",
        tripCurrency: "CAD",
      }),
    ).toBe(true);
    expect(
      isFlightsPreviewAwaitingLiveUpgrade({
        loading: true,
        hasQuotedHandoff: true,
        liveCurrency: "CAD",
        tripCurrency: "CAD",
      }),
    ).toBe(false);
    expect(
      isFlightsPreviewAwaitingLiveUpgrade({
        loading: false,
        hasQuotedHandoff: true,
        liveCurrency: null,
        tripCurrency: "CAD",
      }),
    ).toBe(false);
    expect(
      isFlightsPreviewAwaitingLiveUpgrade({
        loading: true,
        hasQuotedHandoff: false,
        liveCurrency: null,
        tripCurrency: "CAD",
      }),
    ).toBe(false);
  });
});

describe("flightsEmptyStateCopy", () => {
  it("does not use em dashes", () => {
    for (const reason of [null, "no_results", "unreliable_quote", "rate_limited", "provider_budget_unavailable", "api_error"]) {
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

  it("distinguishes a request-limit response from a pricing-service outage", () => {
    const limited = flightsEmptyStateCopy("rate_limited");
    const unavailable = flightsEmptyStateCopy("provider_budget_unavailable");
    expect(limited.title).toMatch(/limited/i);
    expect(limited.body).toMatch(/provider/i);
    expect(unavailable.title).toMatch(/unavailable/i);
    expect(unavailable.body).not.toMatch(/rate.?limit/i);
  });

  it("empty-state copy is not the transient fare-source status flash", () => {
    for (const reason of [null, "no_results", "unreliable_quote", "rate_limited", "provider_budget_unavailable", "api_error"]) {
      const copy = flightsEmptyStateCopy(reason);
      for (const pattern of forbiddenFareSourceStatus) {
        expect(copy.title).not.toMatch(pattern);
        expect(copy.body).not.toMatch(pattern);
      }
    }
  });
});
