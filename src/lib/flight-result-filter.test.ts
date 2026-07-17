import { describe, expect, it } from "vitest";
import type { FlightPrice } from "@/types";
import { passesFlightResultFilters } from "./flight-result-filter";

const quote = (over: Partial<FlightPrice> = {}): FlightPrice => ({
  amount: "680.00",
  amountUsd: 500,
  currency: "CAD",
  isRoundTrip: true,
  deepLinkUrl: "",
  flightOfferId: "",
  lastTicketingDate: null,
  outboundDurationMin: 540,
  returnDurationMin: 560,
  ...over,
});

describe("passesFlightResultFilters", () => {
  it("keeps unresolved cards visible while their fare loads", () => {
    expect(passesFlightResultFilters(false, undefined, { maxPriceUsd: 400, maxDurationHrs: null })).toBe(true);
  });

  it("removes resolved unavailable cards when a flight filter is active", () => {
    expect(passesFlightResultFilters(true, null, { maxPriceUsd: 400, maxDurationHrs: null })).toBe(false);
  });

  it("uses canonical USD rather than comparing the display amount", () => {
    expect(passesFlightResultFilters(true, quote(), { maxPriceUsd: 550, maxDurationHrs: null })).toBe(true);
    expect(passesFlightResultFilters(true, quote(), { maxPriceUsd: 450, maxDurationHrs: null })).toBe(false);
  });

  it("filters either flight leg by maximum duration", () => {
    expect(passesFlightResultFilters(true, quote(), { maxPriceUsd: null, maxDurationHrs: 10 })).toBe(true);
    expect(passesFlightResultFilters(true, quote(), { maxPriceUsd: null, maxDurationHrs: 9 })).toBe(false);
  });
});
