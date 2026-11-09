import { filterRecommendableSpots } from "@/lib/paused-countries";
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
 * Round-robin by country so one windy island chain (Cape Verde) cannot consume
 * the entire Open-Meteo budget before Kalpitiya / Perth / Jeddah are fetched.
 */
export function buildTrendingPollOrder(
  spots: KiteSpot[],
  today: Date = new Date(),
): KiteSpot[] {
  const flyTo = filterRecommendableSpots(spots);
  const tierA = filterTierASpots(flyTo);
  const flyById = new Map(flyTo.map((s) => [s.id, s]));

  const buckets = new Map<string, KiteSpot[]>();
  const pushBucket = (spot: KiteSpot | undefined, front: boolean) => {
    if (!spot) return;
    const key = spot.country || "Unknown";
    const list = buckets.get(key) ?? [];
    if (list.some((s) => s.id === spot.id)) return;
    if (front) list.unshift(spot);
    else list.push(spot);
    buckets.set(key, list);
  };

  for (const id of TRENDING_PRIORITY_SPOT_IDS) {
    pushBucket(flyById.get(id), true);
  }

  const poolIds = getHomepageTrendingCards(today, TRENDING_POOL_MAX).map(
    (c) => c.spotId,
  );
  for (const spot of getSpotsByIds(poolIds)) {
    pushBucket(flyById.get(spot.id), false);
  }
  for (const spot of tierA) {
    pushBucket(spot, false);
  }
  for (const spot of flyTo) {
    pushBucket(spot, false);
  }

  const queues = [...buckets.values()];
  const ordered: KiteSpot[] = [];
  const seen = new Set<string>();
  let progressed = true;
  while (progressed) {
    progressed = false;
    for (const q of queues) {
      while (q.length > 0) {
        const next = q.shift()!;
        if (seen.has(next.id)) continue;
        seen.add(next.id);
        ordered.push(next);
        progressed = true;
        break;
      }
    }
  }
  return ordered;
}
