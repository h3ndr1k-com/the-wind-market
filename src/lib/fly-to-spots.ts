import type { KiteSpot } from "@/types";

/**
 * Montreal-metro lake / river spots that are reachable by car from YUL, not
 * fly-to kite vacation destinations. They must not pollute worldwide trending,
 * deals, or climatology fly-to ranking (Oka, Venise-en-Québec, etc.).
 */
export const YUL_DRIVE_FROM_SPOT_IDS = new Set([
  "bassin-de-chambly-qc",
  "iles-de-boucherville-qc",
  "lake-of-two-mountains-qc",
  "parc-national-oka",
  "plage-des-cantons",
  "sainte-anne-des-plaines",
  "st-timothy-beach-qc",
  "venise-en-quebec",
]);

/** True when the spot is a world fly-to destination (not a local drive-from hub). */
export function isFlyToKiteDestination(spot: KiteSpot): boolean {
  if (YUL_DRIVE_FROM_SPOT_IDS.has(spot.id)) return false;
  // Short drive legs from YUL are day-trip launches, not ticket destinations.
  const t = spot.transfer;
  if (
    t?.mode === "drive" &&
    t.fromAirport === "YUL" &&
    t.approxDurationHours <= 2
  ) {
    return false;
  }
  return true;
}

export function filterFlyToDestinations(spots: KiteSpot[]): KiteSpot[] {
  return spots.filter(isFlyToKiteDestination);
}
