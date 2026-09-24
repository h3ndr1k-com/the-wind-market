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
  const forecasts = await fetchCachedWindForecasts(spots);
  let cards = rankTrendingWorldwide(spots, forecasts, sport);

  if (cards.length < TRENDING_COUNT) {
    const month = new Date().getUTCMonth() + 1;
    const flyTo = filterFlyToDestinations(spots);
    const candidates = rankSpotsByClimatology(flyTo, month, sport).slice(
      0,
      COLD_LIVE_FETCH_CAP,
    );
    const needFetch = candidates.filter((s) => {
      const h = forecasts.get(s.id);
      return !h || h.length === 0;
    });
    if (needFetch.length > 0) {
      const live = await fetchAllWindForecasts(needFetch);
      const merged = new Map<string, HourlyWind[]>(forecasts);
      for (const [id, hourly] of live) {
        if (hourly.length > 0) merged.set(id, hourly);
      }
      for (const s of candidates) {
        const h = forecasts.get(s.id);
        if (h && h.length > 0) merged.set(s.id, h);
      }
      cards = rankTrendingWorldwide(spots, merged, sport);
    }
  }

  return cards.slice(0, TRENDING_COUNT);
}

export async function resolveTrendingCards(sport: SportMode): Promise<{
  cards: TrendingLiveCard[];
  computedAt: number;
  source: "memory" | "persist" | "live";
}> {
  const mem = getCachedTrendingCards(sport);
  if (mem && mem.cards.length > 0) {
    return { cards: mem.cards, computedAt: mem.computedAt, source: "memory" };
  }

  const persisted = await getPersistedTrendingCards(sport);
  if (
    persisted &&
    persisted.cards.length > 0 &&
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
    void upsertPersistedTrendingCards(sport, cards, new Date(computedAt));
  }
  return { cards, computedAt, source: "live" };
}
