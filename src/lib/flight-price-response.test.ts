import { describe, it, expect } from "vitest";
import { classifyPriceOutcome, mapPriceResponse } from "./flight-price-response";

describe("mapPriceResponse", () => {
  it("maps a full response with every optional field", () => {
    const price = mapPriceResponse(
      {
        amount: 342,
        currency: "EUR",
        amountUsd: 380.5,
        deepLinkUrl: "https://sky/x",
        flightOfferId: "off_1",
        lastTicketingDate: "2026-08-01",
        isSplit: true,
        outboundStops: 1,
        returnStops: 0,
        stopsExceedFilter: false,
        outboundDurationMin: 820,
        returnDurationMin: 790,
        outboundDepartTime: "2026-08-08T09:00:00Z",
        outboundArrivalTime: "2026-08-08T22:40:00Z",
        returnDepartTime: "2026-08-15T10:00:00Z",
        returnArrivalTime: "2026-08-15T23:10:00Z",
        carrier: "Aer Lingus",
        carrierIata: "EI",
        median90d: 410,
        sampleCount: 12,
        isDeal: true,
        discountPct: 17,
      },
      true,
    );
    expect(price.amount).toBe("342");
    expect(price.isRoundTrip).toBe(true);
    expect(price.amountUsd).toBe(380.5);
    expect(price.returnDurationMin).toBe(790);
    expect(price.returnArrivalTime).toBe("2026-08-15T23:10:00Z");
    expect(price.isDeal).toBe(true);
    expect(price.isMock).toBe(false);
  });

  it("defaults sparse responses the way every adapter historically did", () => {
    const price = mapPriceResponse({ amount: "99.00", currency: "USD" }, false);
    expect(price).toMatchObject({
      amount: "99.00",
      isRoundTrip: false,
      deepLinkUrl: "",
      flightOfferId: "",
      lastTicketingDate: null,
      median90d: null,
      sampleCount: 0,
      isDeal: false,
      discountPct: 0,
    });
    expect(price.amountUsd).toBeUndefined();
  });

  it("flags mock responses via reason", () => {
    expect(
      mapPriceResponse({ amount: 1, currency: "USD", reason: "mock" }, false).isMock,
    ).toBe(true);
  });

  it("passes through liveDegraded + cachedAt as priceCheckedAt", () => {
    const price = mapPriceResponse(
      {
        amount: 412,
        currency: "CAD",
        liveDegraded: true,
        cachedAt: "2026-10-23T12:00:00.000Z",
      },
      true,
    );
    expect(price.liveDegraded).toBe(true);
    expect(price.priceCheckedAt).toBe("2026-10-23T12:00:00.000Z");
  });

  it("passes through datesApproximate only when the server set it", () => {
    expect(
      mapPriceResponse({ amount: 569, currency: "USD", datesApproximate: true }, true)
        .datesApproximate,
    ).toBe(true);
    expect(
      mapPriceResponse({ amount: 569, currency: "USD" }, true).datesApproximate,
    ).toBeUndefined();
  });

  it("passes fareSource through", () => {
    const price = mapPriceResponse(
      { amount: 1215, currency: "USD", fareSource: "travelpayouts" },
      true,
    );
    expect(price.fareSource).toBe("travelpayouts");
  });
});

describe("classifyPriceOutcome", () => {
  it("treats a priced body as a fare even when a reason is also present", () => {
    expect(classifyPriceOutcome(true, { amount: "1215.00", reason: "mock" })).toBe("price");
  });

  it("hides no-flight cards and keeps unreliable quotes off the price chip", () => {
    expect(classifyPriceOutcome(true, { amount: null, reason: "no_results" })).toBe("no_flight");
    expect(classifyPriceOutcome(true, { amount: null, reason: "unreliable_quote" })).toBe(
      "unreliable",
    );
  });

  it("leaves transient failures as unknown so a cached card fare can stay", () => {
    expect(classifyPriceOutcome(true, { amount: null, reason: "rate_limited" })).toBe("unknown");
    expect(classifyPriceOutcome(false, { amount: null })).toBe("unknown");
  });
});
