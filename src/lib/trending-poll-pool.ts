import { filterFlyToDestinations } from "@/lib/fly-to-spots";
import {
  TRENDING_PRIORITY_SPOT_IDS,
  filterTierASpots,
} from "@/lib/spot-catalog-tier";
import { getSpotsByIds } from "@/lib/spots-db";
import {
  TRENDING_POOL_MAX,
  getHomepageTrendingCards,
} from "@/lib/trending-window";
import type { KiteSpot } from "@/types";

/**
 * Order for time-boxed live wind polls (homepage Trending cold path, /api/trending).
 * 1) Famous priority IDs (Kalpitiya, Sal, Sakalava, Perth/Jeddah, …)
 * 2) This month's climatology snapshot pool (TRENDING_POOL_MAX)
 * 3) Remaining Tier-A fly-to spots
 * 4) Other fly-to (Tier B) — long tail last
 */
export function buildTrendingPollOrder(
  spots: KiteSpot[],
  today: Date = new Date(),
): KiteSpot[] {
  const flyTo = filterFlyToDestinations(spots);
  const tierA = filterTierASpots(flyTo);
  const tierAById = new Map(tierA.map((s) => [s.id, s]));
  const flyById = new Map(flyTo.map((s) => [s.id, s]));

  const ordered: KiteSpot[] = [];
  const seen = new Set<string>();

  const push = (spot: KiteSpot | undefined) => {
    if (!spot || seen.has(spot.id)) return;
    seen.add(spot.id);
    ordered.push(spot);
  };

  for (const id of TRENDING_PRIORITY_SPOT_IDS) {
    push(tierAById.get(id) ?? flyById.get(id));
  }

  const poolIds = getHomepageTrendingCards(today, TRENDING_POOL_MAX).map(
    (c) => c.spotId,
  );
  for (const spot of getSpotsByIds(poolIds)) {
    push(tierAById.get(spot.id) ?? flyById.get(spot.id));
  }

  for (const spot of tierA) {
    push(spot);
  }

  for (const spot of flyTo) {
    push(spot);
  }

  return ordered;
}
