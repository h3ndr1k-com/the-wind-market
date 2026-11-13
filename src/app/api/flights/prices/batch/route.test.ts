import { afterEach, describe, expect, it, vi } from "vitest";
import type { FlightPrice } from "@/types";

const getDiscoveryPricesBatch = vi.fn();

vi.mock("@/lib/flight-cache", () => ({
  getDiscoveryPricesBatch: (...args: unknown[]) => getDiscoveryPricesBatch(...args),
}));

vi.mock("@/lib/route-typical", () => ({
  resolveRouteTypical: vi.fn(async () => ({
    median90d: 900,
    sampleCount: 12,
    isDeal: true,
    discountPct: 35,
    typicalSource: "history",
  })),
}));

vi.mock("@/lib/fx-rates", () => ({
  convertFlightPrice: vi.fn(async (price: FlightPrice) => price),
}));

import { NextRequest } from "next/server";
import { POST } from "@/app/api/flights/prices/batch/route";
import { cacheRouteKey, clientRouteKey } from "@/lib/route-key";

const route = {
  origin: "YUL",
  destination: "POP",
  depart: "2027-02-06",
  returnDate: "2027-02-13",
  adults: 1,
};

const cached: FlightPrice = {
  amount: "580.00",
  currency: "USD",
  isRoundTrip: true,
  deepLinkUrl: "https://www.skyscanner.com/",
  flightOfferId: "off_1",
  lastTicketingDate: null,
};

async function postBatch(exactDates: boolean) {
  getDiscoveryPricesBatch.mockResolvedValue(
    new Map([
      [
        cacheRouteKey({ ...route, maxStops: undefined }),
        {
          price: cached,
          fetchedAt: new Date().toISOString(),
          cacheKey: "YUL→POP→2027-02→7d|P1",
          exactDates,
        },
      ],
    ]),
  );
  const response = await POST(
    new NextRequest("http://localhost/api/flights/prices/batch", {
      method: "POST",
      body: JSON.stringify({ routes: [route], currency: "USD" }),
    }),
  );
  const json = (await response.json()) as {
    prices: Record<string, FlightPrice | null>;
  };
  return json.prices[clientRouteKey({ ...route, maxStops: undefined })];
}

describe("POST /api/flights/prices/batch date exactness", () => {
  afterEach(() => {
    getDiscoveryPricesBatch.mockReset();
  });

  it("flags a same-month fare quoted for other dates and drops its deal verdict", async () => {
    const price = await postBatch(false);
    expect(price).toMatchObject({
      amount: "580.00",
      datesApproximate: true,
      isDeal: false,
      discountPct: 0,
    });
  });

  it("returns an exact-date fare unflagged with its deal verdict", async () => {
    const price = await postBatch(true);
    expect(price).toMatchObject({ amount: "580.00", isDeal: true, discountPct: 35 });
    expect(price?.datesApproximate).toBeUndefined();
  });
});
