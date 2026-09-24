// Resolve the 10 windiest worldwide fly-to cards: memory (3 days) → persist
// → live rank from L2 / a capped Open-Meteo fill. Used by homepage SSR and
// GET /api/trending so a cache miss still paints spots.

import type { SportMode } from "@/components/providers/sport-mode-provider";
import { filterFlyToDestinations } from "@/lib/fly-to-spots";
import { rankSpotsByClimatology } from "@/lib/scoring";
import { getAllSpots } from "@/lib/spots-db";
import {
  getCachedTrendingCards,
  setCachedTrendingCards,
} from "@/lib/trending-cache";
import { rankTrendingWorldwide } from "@/lib/trending-rank";
import type { TrendingLiveCard } from "@/lib/trending-rank";
import {
  getPersistedTrendingCards,
  upsertPersistedTrendingCards,
} from "@/lib/trending-store";
import { TRENDING_COUNT, TRENDING_HOLD_MS } from "@/lib/trending-window";
import {
  fetchAllWindForecasts,
  fetchCachedWindForecasts,
} from "@/lib/wind-api";
import type { HourlyWind } from "@/types";

export const COLD_LIVE_FETCH_CAP = 50;

export function isTrendingScanFresh(
  computedAt: number,
  now: number = Date.now(),
): boolean {
  return now - computedAt < TRENDING_HOLD_MS;
}

async function computeTrendingCards(sport: SportMode): Promise<TrendingLiveCard[]> {
  const spots = await getAllSpots();
  const flyTo = filterFlyToDestinations(spots);
  const forecasts = new Map<string, HourlyWind[]>(
    await fetchCachedWindForecasts(spots),
  );
  let cards = rankTrendingWorldwide(spots, forecasts, sport);

  const month = new Date().getUTCMonth() + 1;
  const queue = rankSpotsByClimatology(flyTo, month, sport);
  let liveFetched = 0;
  let cursor = 0;
  while (
    cards.length < TRENDING_COUNT &&
    cursor < queue.length &&
    liveFetched < COLD_LIVE_FETCH_CAP
  ) {
    const batch: typeof queue = [];
    while (cursor < queue.length && batch.length < 25) {
      const spot = queue[cursor];
      cursor += 1;
      const hourly = forecasts.get(spot.id);
      if (!hourly || hourly.length === 0) batch.push(spot);
    }
    if (batch.length === 0) break;
    const live = await fetchAllWindForecasts(batch);
    liveFetched += batch.length;
    let added = 0;
    for (const [id, hourly] of live) {
      if (hourly.length > 0) {
        forecasts.set(id, hourly);
        added += 1;
      }
    }
    if (added === 0) break;
    cards = rankTrendingWorldwide(spots, forecasts, sport);
  }

  return cards.slice(0, TRENDING_COUNT);
}

export const TRENDING_PARTIAL_TTL_MS = 2 * 60 * 1000;

export async function resolveTrendingCards(sport: SportMode): Promise<{
  cards: TrendingLiveCard[];
  computedAt: number;
  source: "memory" | "persist" | "live";
}> {
  const mem = getCachedTrendingCards(sport);
  if (mem && mem.cards.length > 0) {
    const ttl =
      mem.cards.length >= TRENDING_COUNT
        ? TRENDING_HOLD_MS
        : TRENDING_PARTIAL_TTL_MS;
    if (Date.now() - mem.computedAt < ttl) {
      return { cards: mem.cards, computedAt: mem.computedAt, source: "memory" };
    }
  }

  const persisted = await getPersistedTrendingCards(sport);
  if (
    persisted &&
    persisted.cards.length >= TRENDING_COUNT &&
    isTrendingScanFresh(persisted.computedAt)
  ) {
    setCachedTrendingCards(sport, persisted.cards, persisted.computedAt);
    return {
      cards: persisted.cards,
      computedAt: persisted.computedAt,
      source: "persist",
    };
  }

  const cards = await computeTrendingCards(sport);
  const computedAt = Date.now();
  if (cards.length > 0) {
    setCachedTrendingCards(sport, cards, computedAt);
    if (cards.length >= TRENDING_COUNT) {
      void upsertPersistedTrendingCards(sport, cards, new Date(computedAt));
    }
  }
  return { cards, computedAt, source: "live" };
}
