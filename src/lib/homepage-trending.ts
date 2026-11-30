// Server-only: homepage Trending cards from today's live wind.
// Floor: ≥ 10 kt daytime mean. Stars: today's wind quality (not climatology).
// Empty row if nothing worldwide clears the floor — no sub-floor / 3.2★ dummies.
// Instant first paint: SSR HTML, no /api/trending, no progress bar.
// Prefer warm-wind precomputed L2 bundle; fall back to worldwide L2 forecast
// read + rank (PR A). Never blocks on Open-Meteo during render.
// Same list for every viewer — never filtered by home airport / geolocation.

import { fetchCachedWindForecasts } from "@/lib/wind-api";
import { filterRecommendableSpots } from "@/lib/paused-countries";
import { getAllSpots } from "@/lib/spots-db";
import type { HourlyWind } from "@/types";
import {
  rankTrendingToday,
  type TrendingLiveCard,
} from "@/lib/trending-rank";
import { readTrendingWarmBundle } from "@/lib/trending-warm-cache";
import {
  shouldServeTrendingFixture,
  trendingFixtureCards,
} from "@/lib/trending-fixture";
import { TRENDING_COUNT, TRENDING_MIN_DISPLAY } from "@/lib/trending-window";

/** Full TTL when ranking found a full-enough worldwide set. */
const MEM_TTL_MS = 30 * 60 * 1000;
/**
 * Incomplete / empty memo TTL. Avoids pinning `[]` or a short row for the full
 * window when fewer than TRENDING_MIN_DISPLAY cleared 10 kt.
 */
const INCOMPLETE_MEM_TTL_MS = 60 * 1000;

interface Mem {
  day: string;
  at: number;
  cards: TrendingLiveCard[];
}

let mem: Mem | null = null;
/** Last non-empty rank for the UTC day — survives failed L2 reads. */
let lastGood: Mem | null = null;

function utcDayKey(d = new Date()): string {
  return d.toISOString().slice(0, 10);
}

function memoTtlMs(cards: TrendingLiveCard[]): number {
  return cards.length < TRENDING_MIN_DISPLAY
    ? INCOMPLETE_MEM_TTL_MS
    : MEM_TTL_MS;
}

export function clearHomepageTrendingWindCache(): void {
  mem = null;
  lastGood = null;
}

/**
 * When L2 returned no forecasts for a large fly-to set, treat that as a read
 * failure (timeout / backoff / incomplete budget) rather than "calm planet".
 */
function looksLikeReadFailure(
  spotCount: number,
  forecastCount: number,
): boolean {
  return spotCount > 0 && forecastCount === 0;
}

export async function loadHomepageTrendingCards(
  today: Date = new Date(),
): Promise<TrendingLiveCard[]> {
  const day = utcDayKey(today);
  if (mem && mem.day === day && Date.now() - mem.at < memoTtlMs(mem.cards)) {
    return mem.cards;
  }

  // Warm-wind L2 bundle — one small row, no ~725 forecast scan.
  const warm = await readTrendingWarmBundle();
  if (warm && warm.today.length > 0) {
    const cards = warm.today;
    lastGood = { day, at: Date.now(), cards };
    mem = { day, at: Date.now(), cards };
    return cards;
  }

  const spots = filterRecommendableSpots(await getAllSpots());
  const forecasts: Map<string, HourlyWind[]> = await fetchCachedWindForecasts(
    spots,
    { backgroundRefresh: false },
  );

  if (looksLikeReadFailure(spots.length, forecasts.size)) {
    if (lastGood && lastGood.day === day && lastGood.cards.length > 0) {
      console.warn(
        `[homepage-trending] serve_last_good reason=empty_forecasts spots=${spots.length}`,
      );
      mem = { day, at: Date.now(), cards: lastGood.cards };
      return lastGood.cards;
    }
    if (shouldServeTrendingFixture()) {
      const fixture = trendingFixtureCards(today);
      console.info(
        `[homepage-trending] serve_fixture reason=empty_l2 count=${fixture.length}`,
      );
      mem = { day, at: Date.now(), cards: fixture };
      return fixture;
    }
  }

  const cards = rankTrendingToday(spots, forecasts, TRENDING_COUNT);

  if (cards.length > 0) {
    lastGood = { day, at: Date.now(), cards };
  } else if (
    lastGood &&
    lastGood.day === day &&
    lastGood.cards.length > 0 &&
    looksLikeReadFailure(spots.length, forecasts.size)
  ) {
    mem = { day, at: Date.now(), cards: lastGood.cards };
    return lastGood.cards;
  }

  mem = { day, at: Date.now(), cards };
  return cards;
}
