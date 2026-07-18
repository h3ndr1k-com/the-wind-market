import type { FlightPrice } from "@/types";

export interface FlightResultFilters {
  maxPriceUsd: number | null;
  maxDurationHrs: number | null;
}

/**
 * Unresolved quotes stay visible with a skeleton. Once resolved, unavailable
 * or out-of-range quotes are removed by the parent list before ranks/counts.
 */
export function passesFlightResultFilters(
  resolved: boolean,
  quote: FlightPrice | null | undefined,
  filters: FlightResultFilters,
): boolean {
  if (filters.maxPriceUsd == null && filters.maxDurationHrs == null) return true;
  if (!resolved) return true;
  if (!quote) return false;

  if (filters.maxPriceUsd != null) {
    const usd = quote.amountUsd ??
      (quote.currency.toUpperCase() === "USD" ? parseFloat(quote.amount) : null);
    if (usd != null && Number.isFinite(usd) && usd > filters.maxPriceUsd) return false;
  }

  if (filters.maxDurationHrs != null) {
    const maxMinutes = filters.maxDurationHrs * 60;
    if (quote.outboundDurationMin != null && quote.outboundDurationMin > maxMinutes) return false;
    if (quote.returnDurationMin != null && quote.returnDurationMin > maxMinutes) return false;
  }

  return true;
}
