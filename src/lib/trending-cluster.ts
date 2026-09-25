import { haversineDistance } from "@/lib/utils";

// Nearby same-country spots collapse into one headline (Sal + Santa Maria +
// Boa Vista). A second card is allowed when the next spot is a genuinely
// different place (São Vicente, ~210 km west).
export const TRENDING_GEO_CLUSTER_KM = 150;
export const MAX_TRENDING_PER_COUNTRY = 2;

export function trendingCountryKey(country: string): string {
  const base = country
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
  return base === "cabo verde" ? "cape verde" : base;
}

export type ClusterableCard = {
  spotId: string;
  name: string;
  country: string;
  siblingNames: string[];
};

export type TrendingCoord = { lat: number; lon: number };

/**
 * Collapse clustered duplicates after destinationId grouping.
 * Walks windiest-first: merge into a kept headline when the same country is
 * within TRENDING_GEO_CLUSTER_KM; otherwise keep up to MAX_TRENDING_PER_COUNTRY.
 */
export function clusterTrendingByCountryGeo<T extends ClusterableCard>(
  cards: T[],
  coordsBySpotId: Map<string, TrendingCoord>,
  clusterKm: number = TRENDING_GEO_CLUSTER_KM,
  maxPerCountry: number = MAX_TRENDING_PER_COUNTRY,
): T[] {
  const kept: T[] = [];
  const byCountry = new Map<string, T[]>();

  for (const card of cards) {
    const copy: T = {
      ...card,
      siblingNames: [...card.siblingNames],
    };
    const key = trendingCountryKey(copy.country);
    const existing = byCountry.get(key) ?? [];
    const coord = coordsBySpotId.get(copy.spotId);

    let mergedInto: T | undefined;
    if (coord) {
      mergedInto = existing.find((other) => {
        const otherCoord = coordsBySpotId.get(other.spotId);
        if (!otherCoord) return false;
        return (
          haversineDistance(
            coord.lat,
            coord.lon,
            otherCoord.lat,
            otherCoord.lon,
          ) <= clusterKm
        );
      });
    }

    if (mergedInto) {
      mergedInto.siblingNames.push(copy.name, ...copy.siblingNames);
      continue;
    }
    if (existing.length >= maxPerCountry) continue;

    kept.push(copy);
    byCountry.set(key, [...existing, copy]);
  }

  return kept;
}
