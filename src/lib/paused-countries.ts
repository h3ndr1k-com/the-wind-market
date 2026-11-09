import type { KiteSpot } from "@/types";
import { isFlyToKiteDestination } from "@/lib/fly-to-spots";

/**
 * Manual denylist of countries paused from recommendation surfaces
 * (deals, trending, warm price plans, destination rankings).
 * Catalog spot pages and flight APIs stay intact — paused until Hendrik unpauses.
 */
export const MANUAL_PAUSED_COUNTRIES = new Set(["Cuba"]);

export function isCountryPaused(country: string): boolean {
  return MANUAL_PAUSED_COUNTRIES.has(country);
}

/** Fly-to kite destination that is not on the manual country pause list. */
export function isRecommendableSpot(spot: KiteSpot): boolean {
  return isFlyToKiteDestination(spot) && !isCountryPaused(spot.country);
}

export function filterRecommendableSpots(spots: readonly KiteSpot[]): KiteSpot[] {
  return spots.filter(isRecommendableSpot);
}
