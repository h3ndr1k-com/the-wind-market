import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/supabase/server", () => ({ createServiceClient: vi.fn() }));

import { FlightPriceSchema } from "./flight-cache";
import type { FlightPrice } from "@/types";

// Every field /api/flights/price serves from a cached row. If the cache schema
// doesn't list one, z.object() strips it and Check flight shows "—".
const full: Required<
  Pick<
    FlightPrice,
    | "outboundStops"
    | "returnStops"
    | "outboundDurationMin"
    | "returnDurationMin"
    | "outboundDepartTime"
    | "outboundArrivalTime"
    | "returnDepartTime"
    | "returnArrivalTime"
    | "carrier"
    | "carrierIata"
    | "stopsExceedFilter"
    | "isSplit"
    | "fareSource"
    | "fareBasis"
    | "amountUsd"
    | "priceCheckedAt"
  >
> &
  FlightPrice = {
  amount: "724.72",
  currency: "USD",
  isRoundTrip: true,
  deepLinkUrl: "https://www.skyscanner.ca/",
  flightOfferId: "off_1",
  lastTicketingDate: null,
  outboundStops: 1,
  returnStops: 1,
  outboundDurationMin: 410,
  returnDurationMin: 395,
  outboundDepartTime: "2026-12-24T06:00:00",
  outboundArrivalTime: "2026-12-24T12:50:00",
  returnDepartTime: "2026-12-31T14:10:00",
  returnArrivalTime: "2026-12-31T20:45:00",
  carrier: "Air Canada",
  carrierIata: "AC",
  stopsExceedFilter: false,
  isSplit: false,
  fareSource: "duffel",
  fareBasis: "cheapest-any-stops-v1",
  amountUsd: 724.72,
  priceCheckedAt: "2026-11-28T22:26:09Z",
};

describe("flight cache schema", () => {
  it("keeps every flight detail field the price route serves", () => {
    const parsed = FlightPriceSchema.parse(full);
    for (const key of Object.keys(full) as (keyof typeof full)[]) {
      expect(parsed, key).toHaveProperty(key, full[key]);
    }
  });
});
