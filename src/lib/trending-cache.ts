// SERVER-ONLY. L1 in-memory cache for ranked Trending cards (3-day hold).
// Cold miss ranks live wind; hits skip Open-Meteo until the hold expires.

import type { SportMode } from "@/components/providers/sport-mode-provider";
import type { TrendingLiveCard } from "@/lib/trending-rank";
import { TRENDING_HOLD_MS } from "@/lib/trending-window";

/** Hold the ranked row for 3 days, then scan again. */
export const TRENDING_CACHE_TTL_MS = TRENDING_HOLD_MS;

interface TrendingCacheEntry {
  cards: TrendingLiveCard[];
  computedAt: number;
}

const CACHE = new Map<string, TrendingCacheEntry>();

function cacheKey(sport: SportMode): string {
  return `hold3d:${sport}`;
}

export function getCachedTrendingCards(
  sport: SportMode,
): { cards: TrendingLiveCard[]; computedAt: number } | null {
  const entry = CACHE.get(cacheKey(sport));
  if (!entry) return null;
  if (Date.now() - entry.computedAt >= TRENDING_CACHE_TTL_MS) {
    CACHE.delete(cacheKey(sport));
    return null;
  }
  return entry;
}

export function setCachedTrendingCards(
  sport: SportMode,
  cards: TrendingLiveCard[],
  computedAt: number = Date.now(),
): void {
  CACHE.set(cacheKey(sport), { cards, computedAt });
}

/** For tests — reset between cases. */
export function clearTrendingCache(): void {
  CACHE.clear();
}
