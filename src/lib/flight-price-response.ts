// src/lib/flight-price-response.ts
// ISOMORPHIC, PURE. The single mapping from an /api/flights/price 200 JSON
// body to a FlightPrice. Three client adapters (useFlightPrice,
// useFlightPricesBatch's per-route fallback, DateOptimizer) each hand-built
// this object and their field sets silently drifted — DateOptimizer's copy
// was missing median90d/isDeal/carrier/duration fields the other two carried.
// One mapping means field coverage can't drift a fourth way.

import type { FlightPrice } from "@/types";

// The price endpoint's success-body shape. Everything past amount/currency is
// optional — older L1/L2 entries and mock responses omit fields freely.
export interface PriceApiJson {
  amount: number | string;
  currency: string;
  amountUsd?: number;
  deepLinkUrl?: string;
  flightOfferId?: string;
  lastTicketingDate?: string | null;
  reason?: string;
  isSplit?: boolean;
  outboundStops?: number;
  returnStops?: number;
  stopsExceedFilter?: boolean;
  outboundDurationMin?: number;
  returnDurationMin?: number;
  outboundDepartTime?: string;
  outboundArrivalTime?: string;
  returnDepartTime?: string;
  returnArrivalTime?: string;
  carrier?: string;
  carrierIata?: string;
  median90d?: number | null;
  sampleCount?: number;
  isDeal?: boolean;
  discountPct?: number;
  typicalSource?: import("@/lib/route-typical-source").TypicalSource;
  /** live=1 failed the spend gate / Duffel; body is an L2 cache degrade. */
  liveDegraded?: boolean;
  cachedAt?: string;
  elsewhereFrom?: {
    amount: string | number;
    currency: string;
    deepLinkUrl: string;
  };
}

export function mapPriceResponse(
  json: PriceApiJson,
  isRoundTrip: boolean,
): FlightPrice {
  return {
    amount: String(json.amount),
    currency: json.currency,
    amountUsd: typeof json.amountUsd === "number" ? json.amountUsd : undefined,
    isRoundTrip,
    deepLinkUrl: json.deepLinkUrl ?? "",
    flightOfferId: json.flightOfferId ?? "",
    lastTicketingDate: json.lastTicketingDate ?? null,
    isSplit: json.isSplit,
    isMock: json.reason === "mock",
    outboundStops: json.outboundStops,
    returnStops: json.returnStops,
    stopsExceedFilter: json.stopsExceedFilter,
    outboundDurationMin: json.outboundDurationMin,
    returnDurationMin: json.returnDurationMin,
    outboundDepartTime: json.outboundDepartTime,
    outboundArrivalTime: json.outboundArrivalTime,
    returnDepartTime: json.returnDepartTime,
    returnArrivalTime: json.returnArrivalTime,
    carrier: json.carrier,
    carrierIata: json.carrierIata,
    median90d: json.median90d ?? null,
    sampleCount: json.sampleCount ?? 0,
    isDeal: !!json.isDeal,
    discountPct: json.discountPct ?? 0,
    typicalSource: json.typicalSource ?? null,
    priceCheckedAt: json.cachedAt,
    liveDegraded: json.liveDegraded === true ? true : undefined,
    elsewhereFrom: json.elsewhereFrom
      ? {
          amount: String(json.elsewhereFrom.amount),
          currency: json.elsewhereFrom.currency,
          deepLinkUrl: json.elsewhereFrom.deepLinkUrl,
        }
      : undefined,
  };
}
