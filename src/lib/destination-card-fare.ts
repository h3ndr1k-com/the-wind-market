import type { FlightPrice } from "@/types";
import { worstStops } from "@/lib/flight-stops";

export function quotedFareUsd(price: FlightPrice | null | undefined): number | null {
  if (!price) return null;
  if (price.amountUsd != null && Number.isFinite(price.amountUsd) && price.amountUsd > 0) {
    return price.amountUsd;
  }
  const amount = Number(price.amount);
  return price.currency.toUpperCase() === "USD" && Number.isFinite(amount) && amount > 0
    ? amount
    : null;
}

/** Display/handoff amount from a real FlightPrice quote object (any currency). */
export function usableQuoteAmount(price: FlightPrice | null | undefined): number | null {
  if (!price) return null;
  const amount = Number(price.amount);
  if (!Number.isFinite(amount) || amount <= 0) return null;
  return amount;
}

/**
 * True when the quote is a real cached fare for other dates in the same month
 * (see FlightPrice.datesApproximate). Still the best number available for
 * ranking, but it must wear the "est." label until an exact-date quote lands.
 */
export function isApproximateDatesQuote(
  price: FlightPrice | null | undefined,
): boolean {
  return price?.datesApproximate === true && usableQuoteAmount(price) != null;
}

export interface DisplayedFareForScore {
  /** USD (or display-currency fallback) passed into calculateWindDealScore. */
  flightCost: number | null;
  stops: number | null;
  /** True when the number came from the quote on the card, not the distance model. */
  fromQuote: boolean;
}

/**
 * Fare used for Wind Value. Must be the same quote the card chips — never a
 * distance estimate once a live/cached FlightPrice is on the card. Prefers
 * amountUsd so CAD $1,448 and USD $1,040 of the same offer score identically.
 * If amountUsd is missing, uses the displayed amount rather than swapping in
 * a different modeled fare (that is what made Tortola and Anguilla both 3.5).
 */
/**
 * Fare input for Wind Value ranking and card override. Pending quotes
 * (undefined) still use the distance estimate; a settled null means no
 * bookable fare and the score is wind-only (no silent estimate penalty).
 */
export function fareForDealSorting(
  quote: FlightPrice | null | undefined,
  estimateUsd: number | null,
): DisplayedFareForScore {
  if (quote === null) {
    return { flightCost: null, stops: null, fromQuote: false };
  }
  return displayedFareForScore(quote, estimateUsd);
}

export function displayedFareForScore(
  price: FlightPrice | null | undefined,
  estimateUsd: number | null,
): DisplayedFareForScore {
  if (price) {
    const usd = quotedFareUsd(price);
    const shown = usableQuoteAmount(price);
    const flightCost = usd ?? shown;
    if (flightCost != null) {
      return {
        flightCost,
        stops: worstStops(price.outboundStops, price.returnStops),
        fromQuote: true,
      };
    }
  }
  const estimate =
    estimateUsd != null && Number.isFinite(estimateUsd) && estimateUsd > 0
      ? estimateUsd
      : null;
  return { flightCost: estimate, stops: null, fromQuote: false };
}

/**
 * Zone 3 CTA on deals cards — always opens in-site /flights preview.
 * Real quotes attach quoted_* handoff params; estimates open /flights without them.
 */
export type DestinationFlightCta = {
  mode: "check_flight";
  attachQuoted: boolean;
};

export function resolveDestinationFlightCta(input: {
  price: FlightPrice | null | undefined;
  fare: ReturnType<typeof resolveCardFare>;
}): DestinationFlightCta {
  const amount = usableQuoteAmount(input.price);
  // Another week's fare is not a quote for these dates — never hand it to
  // /flights as the quoted price.
  if (amount != null && !isApproximateDatesQuote(input.price)) {
    return { mode: "check_flight", attachQuoted: true };
  }
  if (input.fare?.kind === "estimate") {
    return { mode: "check_flight", attachQuoted: false };
  }
  return { mode: "check_flight", attachQuoted: false };
}

/** Attach card quote fields so /flights can render when live Duffel is empty. */
export function appendQuotedHandoffParams(
  params: URLSearchParams,
  price: FlightPrice,
  amount: number,
): void {
  params.set("quoted_amount", String(Math.round(amount)));
  params.set("quoted_currency", price.currency || "USD");
  if (price.outboundStops != null) params.set("quoted_out_stops", String(price.outboundStops));
  if (price.returnStops != null) params.set("quoted_ret_stops", String(price.returnStops));
  if (price.outboundDurationMin != null) {
    params.set("quoted_out_dur", String(price.outboundDurationMin));
  }
  if (price.returnDurationMin != null) {
    params.set("quoted_ret_dur", String(price.returnDurationMin));
  }
  if (price.outboundDepartTime) params.set("quoted_out_dep", price.outboundDepartTime);
  if (price.outboundArrivalTime) params.set("quoted_out_arr", price.outboundArrivalTime);
  if (price.returnDepartTime) params.set("quoted_ret_dep", price.returnDepartTime);
  if (price.returnArrivalTime) params.set("quoted_ret_arr", price.returnArrivalTime);
  if (price.carrier) params.set("quoted_carrier", price.carrier);
  if (price.carrierIata) params.set("quoted_carrier_iata", price.carrierIata);
  if (price.deepLinkUrl) params.set("quoted_link", price.deepLinkUrl);
  if (
    price.median90d != null &&
    Number.isFinite(price.median90d) &&
    price.median90d > 0
  ) {
    params.set("quoted_median", String(Math.round(price.median90d)));
  }
  if (price.sampleCount != null && Number.isFinite(price.sampleCount)) {
    params.set("quoted_samples", String(price.sampleCount));
  }
  if (price.typicalSource) {
    params.set("quoted_typical_source", price.typicalSource);
  }
  if (price.priceCheckedAt) {
    params.set("quoted_checked_at", price.priceCheckedAt);
  }
  if (price.isMock) params.set("quoted_mock", "1");
}

/**
 * Visible fare on a deals card.
 *
 * - Live Duffel / cache hits and sample (mock) fares are `live` — never show
 *   the "est." chip for those.
 * - Distance-model placeholders are `estimate` only when there is no quote.
 */
export function resolveCardFare(input: {
  liveAmount: number | null;
  estimateUsd: number | null;
  /** When true, a FlightPrice exists (live or sample) even if amount parse failed. */
  hasQuote?: boolean;
  isMock?: boolean;
}): { amount: number; kind: "live" | "estimate" } | null {
  const live = input.liveAmount;
  if (live != null && Number.isFinite(live) && live > 0) {
    return { amount: live, kind: "live" };
  }
  // Sample / live quote object present but amount unusable — still not an
  // estimate chip (caller shows skeleton / Skyscanner instead of "est.").
  if (input.hasQuote || input.isMock) {
    return null;
  }
  const estimate = input.estimateUsd;
  if (estimate != null && Number.isFinite(estimate) && estimate > 0) {
    return { amount: estimate, kind: "estimate" };
  }
  return null;
}

/** Pulse the chip only when neither a quote nor an estimate can be shown. */
export function shouldPulseFareChip(input: {
  fare: ReturnType<typeof resolveCardFare>;
  awaitingBatch: boolean;
}): boolean {
  return input.fare == null && input.awaitingBatch;
}

/** True only for distance-model / pending placeholders — not live or sample. */
export function shouldShowEstimateLabel(input: {
  fare: ReturnType<typeof resolveCardFare>;
  isMock?: boolean;
  /** Real fare, but quoted for other dates in the month. */
  datesApproximate?: boolean;
}): boolean {
  if (input.isMock) return false;
  if (input.datesApproximate && input.fare != null) return true;
  return input.fare?.kind === "estimate";
}

export function liveFareEmptyLabel(input: {
  noFare: boolean;
  unreliable: boolean;
  rateLimited?: boolean;
}): string {
  if (input.unreliable) return "Fare hidden: looks unreliable";
  if (input.rateLimited) return "Fares busy: try again shortly";
  if (input.noFare) return "No flights found for these dates";
  return "No live fare";
}
