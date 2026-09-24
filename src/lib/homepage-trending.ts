// Server-only: homepage Trending cards with today's live kts.
// Which spots: climatology snapshot (≥4★ worldwide) so the row is never empty
// and never drops to 3.2★ cards. Knots: L1/L2 wind cache (today's daytime
// mean), with a capped Open-Meteo fill for the displayed row only — not
// #109's rank-on-miss of hundreds of spots.

import {
  fetchAllWindForecasts,
  fetchCachedWindForecasts,
} from "@/lib/wind-api";
import { getSpotsByIds } from "@/lib/spots-db";
import type { HourlyWind } from "@/types";
import type { TrendingLiveCard } from "@/lib/trending-rank";
import {
  TRENDING_COUNT,
  getHomepageTrendingCards,
} from "@/lib/trending-window";
import {
  applyTodayWindKts,
  sortByTodayKts,
} from "@/lib/today-wind";

const LIVE_FILL_TIMEOUT_MS = 4000;
const MEM_TTL_MS = 30 * 60 * 1000;

interface Mem {
  day: string;
  at: number;
  cards: TrendingLiveCard[];
}

let mem: Mem | null = null;

function utcDayKey(d = new Date()): string {
  return d.toISOString().slice(0, 10);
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

export function clearHomepageTrendingWindCache(): void {
  mem = null;
}

export async function loadHomepageTrendingCards(
  today: Date = new Date(),
): Promise<TrendingLiveCard[]> {
  const day = utcDayKey(today);
  if (mem && mem.day === day && Date.now() - mem.at < MEM_TTL_MS) {
    return mem.cards;
  }

  const base = getHomepageTrendingCards(today, TRENDING_COUNT);
  const spots = getSpotsByIds(base.map((c) => c.spotId));

  let forecasts = await fetchCachedWindForecasts(spots);
  const missing = spots.filter((s) => (forecasts.get(s.id)?.length ?? 0) === 0);
  if (missing.length > 0) {
    // Cache miss for the displayed 10 only — not a worldwide Open-Meteo scan.
    const live = await withTimeout(
      fetchAllWindForecasts(missing),
      LIVE_FILL_TIMEOUT_MS,
    );
    if (live) {
      const merged = new Map<string, HourlyWind[]>(forecasts);
      for (const [id, hourly] of live) {
        if (hourly.length > 0) merged.set(id, hourly);
      }
      forecasts = merged;
    }
  }

  const cards = sortByTodayKts(applyTodayWindKts(base, forecasts)).slice(
    0,
    TRENDING_COUNT,
  );
  mem = { day, at: Date.now(), cards };
  return cards;
}
