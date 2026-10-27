// Regression fixtures from production quotes (origin YUL, 2026-10-30 to
// 2026-11-01, 1 adult, CAD display). Duffel values are what OBS-01 logged;
// Travelpayouts values are the any-stops fares Hendrik saw (CAD / 1.40).
// These are test data only: no code path may special-case these airports.

import type { FlightPrice } from "@/types";
import type { TpCurrent } from "@/lib/travelpayouts";

export interface OverpricingFixture {
  label: string;
  destination: string;
  // Duffel's pick at max_connections=2. Split = two one-ways summed because
  // the round-trip search returned 0 offers.
  duffel: FlightPrice;
  // Cheapest cached fare for the same dates, any stop count.
  tpExact: TpCurrent;
  // Cheapest fare in the month for the same trip length (per seat).
  tpMonthUsd: number;
  expectedUsd: number;
}

function duffelPrice(amount: string, opts: { isSplit: boolean; stops: number }): FlightPrice {
  return {
    amount,
    currency: "USD",
    isRoundTrip: true,
    deepLinkUrl: "https://www.skyscanner.ca/",
    flightOfferId: "off_fixture",
    lastTicketingDate: null,
    ...(opts.isSplit ? { isSplit: true } : {}),
    outboundStops: opts.stops,
    returnStops: opts.stops,
  };
}

function tp(value: number, numConnections: number): TpCurrent {
  return { value, currency: "USD", numConnections, ticketLink: "" };
}

export const YUL_ROUTE = {
  origin: "YUL",
  depart: "2026-10-30",
  returnDate: "2026-11-01",
  adults: 1,
  maxStops: null,
} as const;

export const OVERPRICING_FIXTURES: OverpricingFixture[] = [
  {
    // Card showed about CA$6,600; Check flight about CA$1,700.
    label: "Tarifa (XRY)",
    destination: "XRY",
    duffel: duffelPrice("4733.79", { isSplit: true, stops: 2 }),
    tpExact: tp(1215, 2),
    tpMonthUsd: 1150,
    expectedUsd: 1215,
  },
  {
    // 69 round-trip offers at <=2 connections, cheapest 2510.58 (about CA$3,500).
    // Cheapest real fare about CA$2,000.
    label: "Cape Verde (SID)",
    destination: "SID",
    duffel: duffelPrice("2510.58", { isSplit: false, stops: 2 }),
    tpExact: tp(1430, 3),
    tpMonthUsd: 1380,
    expectedUsd: 1430,
  },
  {
    // Card showed CA$5,900; Skyscanner cheapest about CA$2,335 with 3 stops.
    label: "Puerto Madryn (PMY)",
    destination: "PMY",
    duffel: duffelPrice("4265.87", { isSplit: true, stops: 2 }),
    tpExact: tp(1670, 3),
    tpMonthUsd: 1600,
    expectedUsd: 1670,
  },
];
