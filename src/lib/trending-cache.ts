// SERVER-ONLY. L1 in-memory cache for GET /api/trending ranked cards.
// Trending is a worldwide re-rank over hundreds of cached wind forecasts —
// recomputing on every homepage load is wasteful when wind L2 already refreshes
// on a 3h cadence. This layer caches the final card list ~24h per sport so
// repeat homepage visits (and CDN/browser caches) skip the Supabase wind read
// + ranking pass. Cold-path Open-Meteo fan-out only runs on a cache miss.
//
// Location: process memory on the serving serverless instance (same pattern as
// wind-api.ts L1). Not persisted to Supabase — durable enough for homepage UX
// because HTTP Cache-Control also advertises the TTL to browsers/CDN.
//
// Last-good: after a successful non-empty rank we keep a copy past TTL so a
// failed L2 read (timeout / incomplete) can serve the previous list instead of
// quietly returning {"cards":[]}.

import type { SportMode } from "@/components/providers/sport-mode-provider";
import type { TrendingLiveCard } from "@/lib/trending-rank";

/** ~24 hours — trending row is "windiest right now", not minute-fresh. */
export const TRENDING_CACHE_TTL_MS = 24 * 60 * 60 * 1000;

interface TrendingCacheEntry {
  cards: TrendingLiveCard[];
  computedAt: number;
}

const CACHE = new Map<string, TrendingCacheEntry>();
/** Survives TTL expiry; never stores empty lists. */
const LAST_GOOD = new Map<string, TrendingCacheEntry>();

function cacheKey(sport: SportMode): string {
  return sport;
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

/**
 * Most recent non-empty trending list for this sport, even if the fresh TTL
 * entry expired. Used when a recompute fails or returns empty after a read
 * outage so the homepage does not flash an empty row.
 */
export function getLastGoodTrendingCards(
  sport: SportMode,
): { cards: TrendingLiveCard[]; computedAt: number } | null {
  const entry = LAST_GOOD.get(cacheKey(sport));
  if (!entry || entry.cards.length === 0) return null;
  return entry;
}

export function setCachedTrendingCards(
  sport: SportMode,
  cards: TrendingLiveCard[],
): void {
  // Never pin an empty list into the 24h cache or last-good.
  if (cards.length === 0) return;
  const entry = { cards, computedAt: Date.now() };
  CACHE.set(cacheKey(sport), entry);
  LAST_GOOD.set(cacheKey(sport), entry);
}

/** For tests — reset between cases. */
export function clearTrendingCache(): void {
  CACHE.clear();
  LAST_GOOD.clear();
}
