import { describe, expect, it } from "vitest";
import { estimateRouteFareUsd } from "@/lib/price-estimate";
import {
  resolveCardFare,
  shouldPulseFareChip,
  shouldShowEstimateLabel,
  quotedFareUsd,
  usableQuoteAmount,
  displayedFareForScore,
  fareForDealSorting,
  resolveDestinationFlightCta,
  isApproximateDatesQuote,
  appendQuotedHandoffParams,
  liveFareEmptyLabel,
} from "./destination-card-fare";

describe("destination card fare while batch pending", () => {
  it("shows estimate during inBatch when modeled fare exists", () => {
    const estimate = estimateRouteFareUsd("YUL", "LPA");
    expect(estimate).not.toBeNull();
    const fare = resolveCardFare({ liveAmount: null, estimateUsd: estimate });
    expect(fare).toEqual({ amount: estimate, kind: "estimate" });
    expect(shouldPulseFareChip({ fare, awaitingBatch: true })).toBe(false);
    expect(shouldShowEstimateLabel({ fare })).toBe(true);
  });

  it("prefers a live quote over the estimate", () => {
    const fare = resolveCardFare({ liveAmount: 412, estimateUsd: 810 });
    expect(fare).toEqual({ amount: 412, kind: "live" });
    expect(shouldShowEstimateLabel({ fare })).toBe(false);
  });

  it("never shows EST when a 1- or 2-stop Duffel quote exists", () => {
    for (const live of [380, 412]) {
      const fare = resolveCardFare({ liveAmount: live, estimateUsd: 900 });
      expect(fare?.kind).toBe("live");
      expect(shouldShowEstimateLabel({ fare })).toBe(false);
    }
  });

  it("shows EST only when there is no bookable offer amount", () => {
    const fare = resolveCardFare({ liveAmount: null, estimateUsd: 720 });
    expect(fare?.kind).toBe("estimate");
    expect(shouldShowEstimateLabel({ fare })).toBe(true);
  });

  it("never labels sample/mock fares as estimates", () => {
    const fare = resolveCardFare({
      liveAmount: 350,
      estimateUsd: 810,
      isMock: true,
      hasQuote: true,
    });
    expect(fare).toEqual({ amount: 350, kind: "live" });
    expect(shouldShowEstimateLabel({ fare, isMock: true })).toBe(false);
  });

  it("does not fall back to est. when a quote object exists without a parseable amount", () => {
    const fare = resolveCardFare({
      liveAmount: null,
      estimateUsd: 810,
      hasQuote: true,
    });
    expect(fare).toBeNull();
    expect(shouldShowEstimateLabel({ fare })).toBe(false);
  });

  it("pulses only when batch pending and estimate is unavailable", () => {
    const fare = resolveCardFare({ liveAmount: null, estimateUsd: null });
    expect(fare).toBeNull();
    expect(shouldPulseFareChip({ fare, awaitingBatch: true })).toBe(true);
    expect(shouldPulseFareChip({ fare, awaitingBatch: false })).toBe(false);
  });

  it("resolves JFK and LGA origin estimates for catalog destinations", () => {
    expect(estimateRouteFareUsd("JFK", "CUN")).not.toBeNull();
    expect(estimateRouteFareUsd("LGA", "AUA")).not.toBeNull();
  });
});

describe("destination card empty fare status", () => {
  it("does not label a hidden outlier as no flights", () => {
    expect(liveFareEmptyLabel({ noFare: false, unreliable: true })).toBe(
      "Fare hidden: looks unreliable",
    );
    expect(liveFareEmptyLabel({ noFare: true, unreliable: false })).toBe(
      "No flights found for these dates",
    );
  });

  it("says fares are busy when throttled, not 'No live fare'", () => {
    expect(
      liveFareEmptyLabel({ noFare: false, unreliable: false, rateLimited: true }),
    ).toBe("Fares busy: try again shortly");
    expect(liveFareEmptyLabel({ noFare: false, unreliable: false })).toBe("No live fare");
  });
});

describe("canonical fare for scoring", () => {
  const base = { isRoundTrip: true, deepLinkUrl: "", flightOfferId: "", lastTicketingDate: null };
  it("rates the same economic fare identically in USD and CAD", () => {
    const usd = { ...base, amount: "400", currency: "USD", amountUsd: 400 };
    const cad = { ...base, amount: "560", currency: "CAD", amountUsd: 400 };
    expect(quotedFareUsd(usd)).toBe(quotedFareUsd(cad));
  });
  it("does not mistake unconverted foreign prices for USD", () => {
    expect(quotedFareUsd({ ...base, amount: "900", currency: "CAD" })).toBeNull();
    expect(quotedFareUsd({ ...base, amount: "400", currency: "USD" })).toBe(400);
    expect(quotedFareUsd({ ...base, amount: "400", currency: "USD", amountUsd: NaN })).toBe(400);
    expect(quotedFareUsd(null)).toBeNull();
  });

  it("scores the quote on the card, never a distance estimate once a fare exists", () => {
    const quote = {
      ...base,
      amount: "1448",
      currency: "CAD",
      amountUsd: 1046,
      outboundStops: 1,
      returnStops: 1,
    };
    const fromQuote = displayedFareForScore(quote, 1600);
    expect(fromQuote).toEqual({
      flightCost: 1046,
      stops: 1,
      fromQuote: true,
    });
    const cadOnly = displayedFareForScore(
      { ...base, amount: "1302", currency: "CAD" },
      1600,
    );
    expect(cadOnly.fromQuote).toBe(true);
    expect(cadOnly.flightCost).toBe(1302);
    expect(cadOnly.flightCost).not.toBe(1600);
    const estimateOnly = displayedFareForScore(null, 1600);
    expect(estimateOnly).toEqual({
      flightCost: 1600,
      stops: null,
      fromQuote: false,
    });
  });

  it("fareForDealSorting uses wind-only when quote settled null, estimate while pending", () => {
    expect(fareForDealSorting(undefined, 900)).toEqual({
      flightCost: 900,
      stops: null,
      fromQuote: false,
    });
    expect(fareForDealSorting(null, 900)).toEqual({
      flightCost: null,
      stops: null,
      fromQuote: false,
    });
  });
});

describe("Check flight handoff / Zone 3 CTA gating", () => {
  const base = {
    isRoundTrip: true,
    deepLinkUrl: "https://duffel.example/offer",
    flightOfferId: "off_1",
    lastTicketingDate: null as string | null,
    outboundStops: 1,
    returnStops: 0,
    outboundDurationMin: 420,
    returnDurationMin: 390,
    carrier: "EasyJet",
  };

  it("attaches quoted_* when a real FlightPrice quote exists", () => {
    const price = { ...base, amount: "412.40", currency: "USD" };
    const fare = resolveCardFare({
      liveAmount: usableQuoteAmount(price),
      estimateUsd: 810,
      hasQuote: true,
    });
    const cta = resolveDestinationFlightCta({ price, fare });
    expect(cta).toEqual({ mode: "check_flight", attachQuoted: true });

    const params = new URLSearchParams();
    appendQuotedHandoffParams(params, price, usableQuoteAmount(price)!);
    expect(params.get("quoted_amount")).toBe("412");
    expect(params.get("quoted_currency")).toBe("USD");
    expect(params.get("quoted_out_stops")).toBe("1");
    expect(params.get("quoted_ret_stops")).toBe("0");
    expect(params.get("quoted_out_dur")).toBe("420");
    expect(params.get("quoted_ret_dur")).toBe("390");
    expect(params.get("quoted_carrier")).toBe("EasyJet");
    expect(params.get("quoted_link")).toBe("https://duffel.example/offer");
  });

  it("hands typical-price and sample-fare fields to Check flight", () => {
    const price = {
      ...base,
      amount: "350",
      currency: "CAD",
      median90d: 500,
      sampleCount: 12,
      typicalSource: "history" as const,
      priceCheckedAt: "2026-10-29T12:00:00.000Z",
      isMock: true,
    };
    const params = new URLSearchParams();
    appendQuotedHandoffParams(params, price, 350);
    expect(params.get("quoted_median")).toBe("500");
    expect(params.get("quoted_samples")).toBe("12");
    expect(params.get("quoted_typical_source")).toBe("history");
    expect(params.get("quoted_checked_at")).toBe("2026-10-29T12:00:00.000Z");
    expect(params.get("quoted_mock")).toBe("1");
  });

  it("routes pure distance estimates to Check flight (/flights preview) without quoted_*", () => {
    const fare = resolveCardFare({ liveAmount: null, estimateUsd: 720 });
    expect(fare?.kind).toBe("estimate");
    const cta = resolveDestinationFlightCta({ price: null, fare });
    expect(cta).toEqual({ mode: "check_flight", attachQuoted: false });
  });

  it("keeps Check flight without quoted_* when there is no fare yet", () => {
    const cta = resolveDestinationFlightCta({
      price: null,
      fare: resolveCardFare({ liveAmount: null, estimateUsd: null }),
    });
    expect(cta).toEqual({ mode: "check_flight", attachQuoted: false });
  });

  it("does not treat a quote object with unusable amount as handoff", () => {
    const price = { ...base, amount: "NaN", currency: "USD" };
    expect(usableQuoteAmount(price)).toBeNull();
    const fare = resolveCardFare({
      liveAmount: null,
      estimateUsd: 810,
      hasQuote: true,
    });
    // hasQuote blocks estimate fallback; no usable amount → no Skyscanner gate
    expect(fare).toBeNull();
    expect(resolveDestinationFlightCta({ price, fare })).toEqual({
      mode: "check_flight",
      attachQuoted: false,
    });
  });
});

describe("cached fare quoted for other dates in the month", () => {
  const otherDates = {
    amount: "811",
    currency: "CAD",
    amountUsd: 580,
    isRoundTrip: true,
    deepLinkUrl: "https://www.skyscanner.com/",
    flightOfferId: "off_other_week",
    lastTicketingDate: null,
    datesApproximate: true,
  };
  const exactDates = { ...otherDates, datesApproximate: undefined };

  it("wears the est. label even though the amount is a real fare", () => {
    const fare = resolveCardFare({ liveAmount: 811, estimateUsd: 900, hasQuote: true });
    expect(isApproximateDatesQuote(otherDates)).toBe(true);
    expect(
      shouldShowEstimateLabel({ fare, datesApproximate: isApproximateDatesQuote(otherDates) }),
    ).toBe(true);
  });

  it("leaves an exact-date quote unlabeled", () => {
    const fare = resolveCardFare({ liveAmount: 811, estimateUsd: 900, hasQuote: true });
    expect(isApproximateDatesQuote(exactDates)).toBe(false);
    expect(
      shouldShowEstimateLabel({ fare, datesApproximate: isApproximateDatesQuote(exactDates) }),
    ).toBe(false);
  });

  it("is not handed to Check flight as the quoted price", () => {
    const fare = resolveCardFare({ liveAmount: 811, estimateUsd: 900, hasQuote: true });
    expect(resolveDestinationFlightCta({ price: otherDates, fare }).attachQuoted).toBe(false);
    expect(resolveDestinationFlightCta({ price: exactDates, fare }).attachQuoted).toBe(true);
  });

  it("still ranks on the cached fare rather than the distance model", () => {
    expect(fareForDealSorting(otherDates, 900)).toMatchObject({
      flightCost: 580,
      fromQuote: true,
    });
  });
});
