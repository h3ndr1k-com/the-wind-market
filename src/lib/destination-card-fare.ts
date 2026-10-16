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

/**
 * Visible fare on a deals card. Live/cached/mock quotes win; otherwise the
 * distance-model estimate fills the chip so `$ $ $` never sits empty.
 */
export function resolveCardFare(input: {
  liveAmount: number | null;
  estimateUsd: number | null;
}): { amount: number; kind: "live" | "estimate" } | null {
  const live = input.liveAmount;
  if (live != null && Number.isFinite(live) && live > 0) {
    return { amount: live, kind: "live" };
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
