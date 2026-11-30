import type { KiteSpot } from "@/types";
import { isFlyToKiteDestination } from "@/lib/fly-to-spots";

/**
 * Manual denylist of countries paused from recommendation surfaces
 * (deals, trending, warm price plans, destination rankings).
 * Catalog spot pages and flight APIs stay intact — paused until Hendrik unpauses.
 *
 * Strings match `spot.country` / `regions.ts` exactly. Iran and Russia have no
 * catalog spots today but stay listed for future imports. Mauritania has
 * Nouadhibou in the catalog; recommendations stay paused until unpaused here.
 */
export const MANUAL_PAUSED_COUNTRIES = new Set([
  "Cuba",
  "Venezuela",
  "Israel",
  "Lebanon",
  "Mauritania",
  "Oman",
  "Somalia",
  "Yemen",
  "Iran",
  "Haiti",
  "Ukraine",
  "Russia",
]);

/**
 * Spot-level pauses when the destination is not a whole-country block.
 * Dakhla is catalogued under Morocco (`dakhla-morocco`, `dakhla-lagoon-morocco`).
 */
export const MANUAL_PAUSED_SPOT_IDS = new Set([
  "dakhla-morocco",
  "dakhla-lagoon-morocco",
]);

export function isCountryPaused(country: string): boolean {
  return MANUAL_PAUSED_COUNTRIES.has(country);
}

export function isSpotPaused(spotId: string): boolean {
  return MANUAL_PAUSED_SPOT_IDS.has(spotId);
}

/** Fly-to kite destination that is not on the manual country/spot pause list. */
export function isRecommendableSpot(spot: KiteSpot): boolean {
  return (
    isFlyToKiteDestination(spot) &&
    !isCountryPaused(spot.country) &&
    !isSpotPaused(spot.id)
  );
}

export function filterRecommendableSpots(spots: readonly KiteSpot[]): KiteSpot[] {
  return spots.filter(isRecommendableSpot);
}
