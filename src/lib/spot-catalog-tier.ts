import type { CatalogTier, KiteSpot } from "@/types";
import { YUL_DRIVE_FROM_SPOT_IDS, isFlyToKiteDestination } from "@/lib/fly-to-spots";

/** Famous windy fly-to spots — polled early (before climatology-only ordering). */
export const TRENDING_PRIORITY_SPOT_IDS: readonly string[] = [
  "kalpitiya-lagoon",
  "sal",
  "santa-maria-sal-kite",
  "baie-de-sakalava",
  "perth-pelican-point",
  "fremantle-port-beach",
  "mandurah-pyramids-beach",
  "safety-bay-wa",
  "south-corniche",
  "silver-sands-beach-club",
  "jeddah-kite-beach",
  "dakhla-lagoon-morocco",
  "cumbuco-brazil-extra",
  "jericoacoara",
  "tarifa",
  "valdevaqueros-tarifa",
  "sotavento-fuerteventura",
  "le-morne-mauritius",
  "paje-zanzibar",
  "cabarete-kite-beach",
];

export function getCatalogTier(spot: KiteSpot): CatalogTier {
  if (spot.catalogTier) return spot.catalogTier;
  if (YUL_DRIVE_FROM_SPOT_IDS.has(spot.id)) return "B";
  const iata = spot.nearestAirport?.trim().toUpperCase();
  if (!iata || iata.length !== 3) return "C";
  if (!isFlyToKiteDestination(spot)) return "B";
  return "A";
}

export function isTierASpot(spot: KiteSpot): boolean {
  return getCatalogTier(spot) === "A";
}

export function filterTierASpots(spots: KiteSpot[]): KiteSpot[] {
  return spots.filter(isTierASpot);
}
