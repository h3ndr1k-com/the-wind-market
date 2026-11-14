import { beforeEach, describe, expect, it, vi } from "vitest";

const getCachedPrice = vi.fn();
const getDiscoveryPricesBatch = vi.fn();
const setCachedPrice = vi.fn().mockResolvedValue(undefined);
const getCurrentCached = vi.fn();
const getMonthWindows = vi.fn();

vi.mock("@/lib/flight-cache", () => ({
  getCachedPrice: (...args: unknown[]) => getCachedPrice(...args),
  getDiscoveryPricesBatch: (...args: unknown[]) => getDiscoveryPricesBatch(...args),
  setCachedPrice: (...args: unknown[]) => setCachedPrice(...args),
  routeKey: (r: { origin: string; destination: string; depart: string; returnDate?: string }) =>
    `${r.origin}|${r.destination}|${r.depart}|${r.returnDate ?? ""}`,
}));

vi.mock("@/lib/travelpayouts", () => ({
  TRAVELPAYOUTS_CONFIGURED: true,
  getCurrentCached: (...args: unknown[]) => getCurrentCached(...args),
  getMonthWindows: (...args: unknown[]) => getMonthWindows(...args),
}));

vi.mock("@/lib/flight-api", () => ({
  buildSkyscannerUrl: () => "https://www.skyscanner.net/test",
}));

import { findLiveDegradedQuote } from "./flight-live-degrade";

const samplePrice = {
  amount: "999.00",
  currency: "USD",
  isRoundTrip: true,
  deepLinkUrl: "https://example.com",
  flightOfferId: "off_1",
  lastTicketingDate: null,
  outboundStops: 1,
  returnStops: 1,
  priceCheckedAt: "2026-10-20T12:00:00.000Z",
};

describe("findLiveDegradedQuote", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getCachedPrice.mockResolvedValue(null);
    getDiscoveryPricesBatch.mockResolvedValue(new Map());
    getCurrentCached.mockResolvedValue(null);
    getMonthWindows.mockResolvedValue(null);
  });

  it("prefers exact L2 over discovery and Travelpayouts", async () => {
    getCachedPrice.mockResolvedValue(samplePrice);
    const hit = await findLiveDegradedQuote({
      origin: "GIB",
      destination: "AUA",
      depart: "2026-10-30",
      returnDate: "2026-11-06",
    });
    expect(hit?.source).toBe("l2");
    expect(hit?.price.amount).toBe("999.00");
    expect(hit?.datesApproximate).toBe(false);
    expect(getDiscoveryPricesBatch).not.toHaveBeenCalled();
  });

  it("falls back to same-month discovery when exact L2 misses", async () => {
    getDiscoveryPricesBatch.mockResolvedValue(
      new Map([
        [
          "GIB|AUA|2026-10-30|2026-11-06",
          {
            price: { ...samplePrice, amount: "888.00" },
            fetchedAt: "2026-10-21T00:00:00.000Z",
            cacheKey: "GIB|AUA|2026-10-30|2026-11-06",
            exactDates: false,
          },
        ],
      ]),
    );
    const hit = await findLiveDegradedQuote({
      origin: "GIB",
      destination: "AUA",
      depart: "2026-10-30",
      returnDate: "2026-11-06",
    });
    expect(hit?.source).toBe("discovery");
    expect(hit?.price.amount).toBe("888.00");
    // Another week's fare must be flagged, not passed off as these dates.
    expect(hit?.datesApproximate).toBe(true);
  });

  it("falls back to Travelpayouts when caches miss", async () => {
    getCurrentCached.mockResolvedValue({
      value: 777,
      currency: "USD",
      numConnections: 2,
      ticketLink: "https://tp.example/x",
    });
    const hit = await findLiveDegradedQuote({
      origin: "GIB",
      destination: "ANU",
      depart: "2026-10-30",
      returnDate: "2026-11-06",
    });
    expect(hit?.source).toBe("travelpayouts");
    expect(hit?.price.amount).toBe("777.00");
    expect(hit?.datesApproximate).toBe(false);
    expect(setCachedPrice).toHaveBeenCalled();
  });

  it("flags a Travelpayouts month window that is not the requested dates", async () => {
    getMonthWindows.mockResolvedValue([
      {
        departDate: "2026-10-16",
        returnDate: "2026-10-23",
        value: 555,
        currency: "USD",
        numConnections: 1,
        ticketLink: "https://tp.example/y",
      },
    ]);
    const hit = await findLiveDegradedQuote({
      origin: "GIB",
      destination: "ANU",
      depart: "2026-10-30",
      returnDate: "2026-11-06",
    });
    expect(hit?.source).toBe("travelpayouts");
    expect(hit?.price.amount).toBe("555.00");
    expect(hit?.datesApproximate).toBe(true);
  });

  it("returns null when no fallback source has a fare", async () => {
    const hit = await findLiveDegradedQuote({
      origin: "GIB",
      destination: "AUA",
      depart: "2026-10-30",
      returnDate: "2026-11-06",
    });
    expect(hit).toBeNull();
  });
});
