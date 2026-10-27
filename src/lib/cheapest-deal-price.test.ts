import { describe, expect, it } from "vitest";
import { cheapestDealPrice, destinationHasNoBookableFlight } from "@/lib/cheapest-deal-price";
import { clientRouteKey } from "@/lib/route-key";
import type { FlightPrice, KiteSpot } from "@/types";

function fare(amount: string): FlightPrice {
  return {
    amount,
    currency: "CAD",
    isRoundTrip: true,
    deepLinkUrl: "https://www.skyscanner.net/x",
    flightOfferId: "x",
    lastTicketingDate: null,
  };
}

const spot: KiteSpot = {
  id: "punta-penne",
  locationSlug: "brindisi-apani",
  name: "Punta Penne",
  country: "Italy",
  lat: 40.71,
  lon: 17.8,
  conditions: ["flat"],
  skillLevels: ["beginner"],
  bestMonths: [7],
  nearestAirport: "BDS",
  altAirports: ["BRI"],
};

describe("cheapestDealPrice", () => {
  it("picks BRI when cheaper than BDS", () => {
    const prices = new Map<string, FlightPrice | null>([
      [
        clientRouteKey({
          origin: "YUL",
          destination: "BDS",
          depart: "2026-10-27",
          returnDate: "2026-11-03",
        }),
        fare("2083.00"),
      ],
      [
        clientRouteKey({
          origin: "YUL",
          destination: "BRI",
          depart: "2026-10-27",
          returnDate: "2026-11-03",
        }),
        fare("1976.00"),
      ],
    ]);
    const hit = cheapestDealPrice({
      origin: "YUL",
      primaryAirport: "BDS",
      spots: [spot],
      depart: "2026-10-27",
      returnDate: "2026-11-03",
      cardPrices: prices,
      settled: true,
    });
    expect(hit.airport).toBe("BRI");
    expect(hit.price?.amount).toBe("1976.00");
  });
});

describe("destinationHasNoBookableFlight", () => {
  const window = {
    origin: "YUL",
    depart: "2026-10-30",
    returnDate: "2026-11-01",
  };

  it("hides a destination only when every priced airport has no bookable flight", () => {
    const keys = new Set([
      clientRouteKey({ ...window, destination: "BDS" }),
      clientRouteKey({ ...window, destination: "BRI" }),
    ]);
    expect(
      destinationHasNoBookableFlight({
        ...window,
        primaryAirport: "BDS",
        spots: [spot],
        noFlightKeys: keys,
      }),
    ).toBe(true);
  });

  it("keeps the card when one airport still has a fare or is unresolved", () => {
    const onlyBds = new Set([clientRouteKey({ ...window, destination: "BDS" })]);
    expect(
      destinationHasNoBookableFlight({
        ...window,
        primaryAirport: "BDS",
        spots: [spot],
        noFlightKeys: onlyBds,
      }),
    ).toBe(false);
    expect(
      destinationHasNoBookableFlight({
        ...window,
        primaryAirport: "BDS",
        spots: [spot],
        noFlightKeys: new Set(),
      }),
    ).toBe(false);
  });
});
