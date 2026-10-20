// Server-only: homepage Trending cards from today's live wind.
// Floor: ≥ 10 kt daytime mean. Stars: today's wind quality (not climatology).
// Empty row if nothing worldwide clears the floor — no sub-floor / 3.2★ dummies.
// Instant first paint: SSR HTML, no /api/trending, no progress bar.
// Worldwide: L2 cache across fly-to spots (fresh + stale). Never blocks on
// Open-Meteo during render — bulk refresh is the warm-wind cron / GH workflow.
// Same list for every viewer — never filtered by home airport / geolocation.

import { fetchCachedWindForecasts } from "@/lib/wind-api";
import { filterFlyToDestinations } from "@/lib/fly-to-spots";
import { getAllSpots } from "@/lib/spots-db";
import type { HourlyWind } from "@/types";
import {
  rankTrendingToday,
  type TrendingLiveCard,
} from "@/lib/trending-rank";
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
}

export async function loadHomepageTrendingCards(
  today: Date = new Date(),
): Promise<TrendingLiveCard[]> {
  const day = utcDayKey(today);
  if (mem && mem.day === day && Date.now() - mem.at < memoTtlMs(mem.cards)) {
    return mem.cards;
  }

  const spots = filterFlyToDestinations(await getAllSpots());
  const forecasts: Map<string, HourlyWind[]> = await fetchCachedWindForecasts(
    spots,
    { backgroundRefresh: false },
  );
  const cards = rankTrendingToday(spots, forecasts, TRENDING_COUNT);

  mem = { day, at: Date.now(), cards };
  return cards;
}
