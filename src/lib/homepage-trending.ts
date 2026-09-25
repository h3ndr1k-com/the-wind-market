// Server-only: homepage Trending from today's live wind on a country-diverse
// Tier-A poll (not hundreds of Open-Meteo calls). Falls back to the climatology
// snapshot overlay only when the live rank is empty.

import { fetchAllWindForecasts } from "@/lib/wind-api";
import { filterFlyToDestinations } from "@/lib/fly-to-spots";
import { getAllSpots } from "@/lib/spots-db";
import { buildTrendingPollOrder } from "@/lib/trending-poll-pool";
import type { HourlyWind } from "@/types";
import {
  rankTrendingWorldwide,
  type TrendingLiveCard,
} from "@/lib/trending-rank";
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

  const liveRanked = rankTrendingWorldwide(pollSpots, forecasts).slice(
    0,
    TRENDING_COUNT,
  );
  const cards =
    liveRanked.length > 0
      ? liveRanked
      : sortByTodayKts(applyTodayWindKts(base, forecasts)).slice(
          0,
          TRENDING_COUNT,
        );
  mem = { day, at: Date.now(), cards };
  return cards;
}
