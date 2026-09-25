// Server-only: homepage Trending cards with today's live kts.
// Which spots: climatology snapshot (≥4★ worldwide) so the row is never empty
// and never drops to 3.2★ cards. Knots: wind L1/L2 (today's daytime mean).
// fetchAllWindForecasts already prefers L2 and only fans out to Open-Meteo
// for the displayed 10 — not #109's rank-on-miss of hundreds of spots.

import { fetchAllWindForecasts } from "@/lib/wind-api";
import { filterFlyToDestinations } from "@/lib/fly-to-spots";
import { getAllSpots } from "@/lib/spots-db";
import { buildTrendingPollOrder } from "@/lib/trending-poll-pool";
import type { HourlyWind } from "@/types";
import type { TrendingLiveCard } from "@/lib/trending-rank";
import {
  TRENDING_COUNT,
  TRENDING_POOL_MAX,
  getHomepageTrendingCards,
} from "@/lib/trending-window";
import {
  applyTodayWindKts,
  sortByTodayKts,
} from "@/lib/today-wind";

const LIVE_FILL_TIMEOUT_MS = 8000;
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
  const flyTo = filterFlyToDestinations(await getAllSpots());
  const pollSpots = buildTrendingPollOrder(flyTo, today).slice(
    0,
    TRENDING_POOL_MAX,
  );

  const live = await withTimeout(
    fetchAllWindForecasts(pollSpots),
    LIVE_FILL_TIMEOUT_MS,
  );
  const forecasts: Map<string, HourlyWind[]> = live ?? new Map();

  const cards = sortByTodayKts(applyTodayWindKts(base, forecasts)).slice(
    0,
    TRENDING_COUNT,
  );
  mem = { day, at: Date.now(), cards };
  return cards;
}
