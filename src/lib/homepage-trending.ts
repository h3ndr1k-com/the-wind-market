// Server-only: homepage Trending cards from today's live wind.
// Floor: ≥ 10 kt daytime mean. Stars: today's wind quality (not climatology).
// Empty row if nothing worldwide clears the floor — no sub-floor / 3.2★ dummies.
// Instant first paint: SSR HTML, no /api/trending, no progress bar.
// Worldwide: L2 cache across fly-to spots first. Cold Open-Meteo is time-boxed
// in chunks using the country-round-robin Tier-A poll order (priority +
// climatology pool + rest) — never #109's wait-for-hundreds rank-on-miss.
// Same list for every viewer — never filtered by home airport / geolocation.

import {
  fetchAllWindForecasts,
  fetchCachedWindForecasts,
} from "@/lib/wind-api";
import { filterFlyToDestinations } from "@/lib/fly-to-spots";
import { getAllSpots } from "@/lib/spots-db";
import { buildTrendingPollOrder } from "@/lib/trending-poll-pool";
import type { HourlyWind } from "@/types";
import {
  rankTrendingToday,
  type TrendingLiveCard,
} from "@/lib/trending-rank";
import { TRENDING_COUNT, TRENDING_MIN_DISPLAY } from "@/lib/trending-window";

const LIVE_FILL_TIMEOUT_MS = 8000;
const LIVE_FILL_CHUNK = 40;
/** Full TTL when ranking found a full-enough worldwide set. */
const MEM_TTL_MS = 30 * 60 * 1000;
/**
 * Incomplete / empty memo TTL. Avoids pinning `[]` or a short row for the full
 * window when fill timed out or fewer than TRENDING_MIN_DISPLAY cleared 10 kt,
 * while still rate-limiting Open-Meteo.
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

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T | null> {
  return new Promise((resolve) => {
    const t = setTimeout(() => resolve(null), ms);
    promise
      .then((value) => {
        clearTimeout(t);
        resolve(value);
      })
      .catch(() => {
        clearTimeout(t);
        resolve(null);
      });
  });
}

function hasForecast(forecasts: Map<string, HourlyWind[]>, id: string): boolean {
  const hourly = forecasts.get(id);
  return !!hourly && hourly.length > 0;
}

function mergeForecasts(
  base: Map<string, HourlyWind[]>,
  extra: Map<string, HourlyWind[]>,
): Map<string, HourlyWind[]> {
  const out = new Map(base);
  for (const [id, hourly] of extra) {
    if (hourly.length > 0) out.set(id, hourly);
  }
  return out;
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
  let forecasts: Map<string, HourlyWind[]> =
    await fetchCachedWindForecasts(spots);
  let cards = rankTrendingToday(spots, forecasts, TRENDING_COUNT);

  if (cards.length < TRENDING_COUNT) {
    const need = buildTrendingPollOrder(spots, today).filter(
      (s) => !hasForecast(forecasts, s.id),
    );
    const deadline = Date.now() + LIVE_FILL_TIMEOUT_MS;
    for (let i = 0; i < need.length; i += LIVE_FILL_CHUNK) {
      const left = deadline - Date.now();
      if (left <= 0) break;
      const chunk = need.slice(i, i + LIVE_FILL_CHUNK);
      const live = await withTimeout(fetchAllWindForecasts(chunk), left);
      if (!live) break;
      forecasts = mergeForecasts(forecasts, live);
      cards = rankTrendingToday(spots, forecasts, TRENDING_COUNT);
      if (cards.length >= TRENDING_COUNT) break;
    }
  }

  mem = { day, at: Date.now(), cards };
  return cards;
}
