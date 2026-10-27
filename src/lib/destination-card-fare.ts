import type { FlightPrice } from "@/types";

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
 * Zone 3 CTA on deals cards.
 * - Real quote object → Check flight + quoted_* handoff to /flights.
 * - Pure distance estimate → Skyscanner only (never promise empty Check flight).
 */
export type DestinationFlightCta =
  | { mode: "check_flight"; attachQuoted: boolean }
  | { mode: "skyscanner"; attachQuoted: false };

export function resolveDestinationFlightCta(input: {
  price: FlightPrice | null | undefined;
  fare: ReturnType<typeof resolveCardFare>;
}): DestinationFlightCta {
  const amount = usableQuoteAmount(input.price);
  if (amount != null) {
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
  if (price.carrier) params.set("quoted_carrier", price.carrier);
  if (price.deepLinkUrl) params.set("quoted_link", price.deepLinkUrl);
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
}): boolean {
  if (input.isMock) return false;
  return input.fare?.kind === "estimate";
}
