/**
 * Flight "deal" threshold used by the Trending Spots section on the home page.
 *
 * A spot qualifies as a deal when BOTH:
 *   1. Wind conditions are strong (handled upstream in the ranker, ≥20 kts)
 *   2. Current flight price is at or below the threshold below
 *
 * The threshold is intentionally simple right now — a single EUR cap. More
 * elaborate heuristics to consider when tuning:
 *   - Distance-tiered caps (Europe ≤ €350, mid-haul ≤ €700, long-haul ≤ €1000)
 *   - Percentile-based ("lowest 30% of returned prices across the board")
 *   - Price per kiteable hour ("< €15/h of rideable wind in forecast window")
 *
 * Keep the signature — `(priceEur: number | null) => boolean` — the rest of
 * the UI already depends on it.
 */

// Round-trip cap in EUR. Prices above this are not considered "deals."
// TODO(hendrik): tune based on real Duffel quotes you see in the wild.
const DEAL_CAP_EUR = 600;

export function isFlightDeal(priceEur: number | null): boolean {
  if (priceEur == null) return false;
  return priceEur <= DEAL_CAP_EUR;
}
