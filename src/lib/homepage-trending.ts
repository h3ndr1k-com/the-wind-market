// Server-only: homepage Trending cards from today's live wind.
// Floor: ≥ 10 kt daytime mean. Stars: today's wind quality (not climatology).
// Empty row if nothing worldwide clears the floor — no sub-floor / 3.2★ dummies.
// Instant first paint: SSR HTML, no /api/trending, no progress bar.
// Prefer warm-wind precomputed L2 bundle; fall back to worldwide L2 forecast
// read + rank (PR A). Never blocks on Open-Meteo during render.
// Same list for every viewer — never filtered by home airport / geolocation.
//
// Soft-nav / cold serverless: process last-good is instance-local. When a
// re-rank would return [] because L2 read failed or was incomplete, prefer
// last-good, then a stale warm bundle (up to 48h), then the dev fixture —
// never flash “no spots” when we still have a recent non-empty list.

import { filterRecommendableSpots } from "@/lib/paused-countries";
import { getAllSpots } from "@/lib/spots-db";
import type { HourlyWind } from "@/types";
import {
  rankTrendingToday,
  type TrendingLiveCard,
} from "@/lib/trending-rank";
import {
  readTrendingWarmBundle,
  TRENDING_WARM_STALE_FALLBACK_MS,
} from "@/lib/trending-warm-cache";
import {
  shouldServeTrendingFixture,
  trendingFixtureCards,
} from "@/lib/trending-fixture";
import { TRENDING_COUNT, TRENDING_MIN_DISPLAY } from "@/lib/trending-window";
import { readWindForecastsForServe } from "@/lib/wind-cache";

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
  /** Override — disaster fallbacks use a short TTL so recovery is not hidden. */
  ttlMs?: number;
}

let mem: Mem | null = null;
/** Last non-empty rank for the UTC day — survives failed L2 reads. */
let lastGood: Mem | null = null;

function utcDayKey(d = new Date()): string {
  return d.toISOString().slice(0, 10);
}

function memoTtlMs(entry: Mem): number {
  if (entry.ttlMs != null) return entry.ttlMs;
  return entry.cards.length < TRENDING_MIN_DISPLAY
    ? INCOMPLETE_MEM_TTL_MS
    : MEM_TTL_MS;
}

export function clearHomepageTrendingWindCache(): void {
  mem = null;
  lastGood = null;
}

/**
 * When L2 returned no forecasts for a large fly-to set, or the serve read
 * stopped early (budget / chunk timeout), treat that as a read failure rather
 * than "calm planet".
 */
export function looksLikeReadFailure(
  spotCount: number,
  forecastCount: number,
  incomplete = false,
): boolean {
  if (spotCount <= 0) return false;
  if (incomplete) return true;
  if (forecastCount === 0) return true;
  // Thin slices after a mid-scan abort look like calm weather if we rank them.
  const minCoverage = Math.min(50, Math.max(1, Math.ceil(spotCount * 0.05)));
  return forecastCount < minCoverage;
}

async function serveDisasterFallback(
  day: string,
  today: Date,
  reason: string,
): Promise<TrendingLiveCard[] | null> {
  if (lastGood && lastGood.day === day && lastGood.cards.length > 0) {
    console.warn(
      `[homepage-trending] serve_last_good reason=${reason} count=${lastGood.cards.length}`,
    );
    mem = {
      day,
      at: Date.now(),
      cards: lastGood.cards,
      ttlMs: INCOMPLETE_MEM_TTL_MS,
    };
    return lastGood.cards;
  }

  const staleWarm = await readTrendingWarmBundle({
    maxStaleMs: TRENDING_WARM_STALE_FALLBACK_MS,
  });
  if (staleWarm && staleWarm.today.length > 0) {
    console.warn(
      `[homepage-trending] serve_stale_warm reason=${reason} count=${staleWarm.today.length}`,
    );
    const cards = staleWarm.today;
    // Keep lastGood for the next cold miss, but only pin mem briefly so a
    // recovered L2/warm write is not hidden for the full 30 min TTL.
    lastGood = { day, at: Date.now(), cards };
    mem = { day, at: Date.now(), cards, ttlMs: INCOMPLETE_MEM_TTL_MS };
    return cards;
  }

  if (shouldServeTrendingFixture()) {
    const fixture = trendingFixtureCards(today);
    if (fixture.length > 0) {
      console.info(
        `[homepage-trending] serve_fixture reason=${reason} count=${fixture.length}`,
      );
      mem = { day, at: Date.now(), cards: fixture, ttlMs: INCOMPLETE_MEM_TTL_MS };
      return fixture;
    }
  }

  return null;
}

export async function loadHomepageTrendingCards(
  today: Date = new Date(),
): Promise<TrendingLiveCard[]> {
  const day = utcDayKey(today);
  if (mem && mem.day === day && Date.now() - mem.at < memoTtlMs(mem)) {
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
  let forecasts: Map<string, HourlyWind[]> = new Map();
  let incomplete = false;
  try {
    const served = await readWindForecastsForServe(spots.map((s) => s.id));
    forecasts = served.forecasts;
    incomplete = !!served.incomplete;
  } catch {
    incomplete = true;
  }

  const readFailed = looksLikeReadFailure(
    spots.length,
    forecasts.size,
    incomplete,
  );

  if (readFailed) {
    const fallback = await serveDisasterFallback(
      day,
      today,
      incomplete ? "incomplete_l2" : "empty_forecasts",
    );
    if (fallback) return fallback;
  }

  const cards = rankTrendingToday(spots, forecasts, TRENDING_COUNT);

  if (cards.length > 0) {
    lastGood = { day, at: Date.now(), cards };
    mem = { day, at: Date.now(), cards };
    return cards;
  }

  if (readFailed) {
    const fallback = await serveDisasterFallback(day, today, "rank_empty");
    if (fallback) return fallback;
  }

  // Honest empty (calm worldwide) — short memo only.
  mem = { day, at: Date.now(), cards };
  return cards;
}
