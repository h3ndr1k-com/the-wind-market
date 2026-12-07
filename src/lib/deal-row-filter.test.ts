import { describe, expect, it } from "vitest";
import { dealRowPassesFlightFilters } from "@/lib/deal-row-filter";
import { clientRouteKey } from "@/lib/route-key";
import type { FlightPrice, KiteSpot } from "@/types";

const spot: KiteSpot = {
  id: "orient-bay",
  locationSlug: "orient-bay",
  name: "Orient Bay",
  country: "Saint Martin",
  lat: 18.1,
  lon: -63,
  conditions: ["flat"],
  skillLevels: ["beginner"],
  bestMonths: [1],
  nearestAirport: "SXM",
};

const trip = { origin: "YUL", depart: "2027-01-09", returnDate: "2027-01-16" };

function keyFor(maxStops: number | null) {
  return clientRouteKey({ ...trip, destination: "SXM", maxStops });
}

function fare(over: Partial<FlightPrice> = {}): FlightPrice {
  return {
    amount: "700.00",
    amountUsd: 520,
    currency: "CAD",
    isRoundTrip: true,
    deepLinkUrl: "https://www.skyscanner.net/x",
    flightOfferId: "x",
    lastTicketingDate: null,
    outboundDurationMin: 600,
    returnDurationMin: 620,
    ...over,
  };
}

function passes(
  prices: Map<string, FlightPrice | null>,
  opts: {
    maxStops?: number | null;
    maxDurationHrs?: number | null;
    maxPriceUsd?: number | null;
    confirmedNoFareKeys?: Set<string>;
  } = {},
) {
  return dealRowPassesFlightFilters({
    ...trip,
    primaryAirport: "SXM",
    spots: [spot],
    maxStops: opts.maxStops ?? null,
    cardPrices: prices,
    confirmedNoFareKeys: opts.confirmedNoFareKeys ?? new Set(),
    filters: {
      maxPriceUsd: opts.maxPriceUsd ?? null,
      maxDurationHrs: opts.maxDurationHrs ?? null,
    },
  });
}

describe("dealRowPassesFlightFilters", () => {
  it("keeps a card whose stops-capped fare is only a cache miss (null) when a duration cap is set", () => {
    // The batch route answers every cache miss with null, and the cron warms
    // only the uncapped tier, so 1-stop / non-stop searches are all misses.
    const prices = new Map<string, FlightPrice | null>([[keyFor(1), null]]);
    expect(passes(prices, { maxStops: 1, maxDurationHrs: 15 })).toBe(true);
  });

  it("keeps a cache-miss card when a price cap is set with non-stop", () => {
    const prices = new Map<string, FlightPrice | null>([[keyFor(0), null]]);
    expect(passes(prices, { maxStops: 0, maxPriceUsd: 800 })).toBe(true);
  });

  it("keeps a card whose fare is not in the map yet", () => {
    expect(passes(new Map(), { maxStops: 1, maxDurationHrs: 15 })).toBe(true);
  });

  it("drops a card once a provider confirmed there is no bookable fare", () => {
    const prices = new Map<string, FlightPrice | null>([[keyFor(1), null]]);
    expect(
      passes(prices, {
        maxStops: 1,
        maxDurationHrs: 15,
        confirmedNoFareKeys: new Set([keyFor(1)]),
      }),
    ).toBe(false);
  });

  it("drops a priced card whose flight is longer than the duration cap", () => {
    const prices = new Map([[keyFor(1), fare({ outboundDurationMin: 16 * 60 })]]);
    expect(passes(prices, { maxStops: 1, maxDurationHrs: 15 })).toBe(false);
  });

  it("keeps a priced card whose flight fits the duration cap", () => {
    const prices = new Map([[keyFor(1), fare({ outboundDurationMin: 14 * 60 })]]);
    expect(passes(prices, { maxStops: 1, maxDurationHrs: 15 })).toBe(true);
  });

  it("drops a priced card over the price cap", () => {
    const prices = new Map([[keyFor(null), fare({ amountUsd: 900 })]]);
    expect(passes(prices, { maxPriceUsd: 800 })).toBe(false);
  });
});
