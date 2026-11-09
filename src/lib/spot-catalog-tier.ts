import type { CatalogTier, KiteSpot } from "@/types";
import { YUL_DRIVE_FROM_SPOT_IDS } from "@/lib/fly-to-spots";
import { isRecommendableSpot } from "@/lib/paused-countries";

/** Famous windy fly-to spots — polled early (before climatology-only ordering). */
export const TRENDING_PRIORITY_SPOT_IDS: readonly string[] = [
  "kalpitiya-lagoon",
  "baie-de-sakalava",
  "perth-pelican-point",
  "fremantle-port-beach",
  "jeddah-kite-beach",
  "dakhla-lagoon-morocco",
  "jericoacoara",
  "tarifa",
  "le-morne-mauritius",
  "paje-zanzibar",
  "cabarete-kite-beach",
  "sal",
  "sotavento-fuerteventura",
  "pozo-izquierdo",
  "hood-river-event-site",
  "kanaha-maui",
  "el-yaque",
  "maui",
  "cape-town-blouberg",
  "prea-ceara",
];

export function getCatalogTier(spot: KiteSpot): CatalogTier {
  if (spot.catalogTier) return spot.catalogTier;
  if (YUL_DRIVE_FROM_SPOT_IDS.has(spot.id)) return "B";
  const iata = spot.nearestAirport?.trim().toUpperCase();
  if (!iata || iata.length !== 3) return "C";
  if (!isRecommendableSpot(spot)) return "B";
  return "A";
}

export function isTierASpot(spot: KiteSpot): boolean {
  return getCatalogTier(spot) === "A";
}

export function filterTierASpots(spots: KiteSpot[]): KiteSpot[] {
  return spots.filter(isTierASpot);
}
