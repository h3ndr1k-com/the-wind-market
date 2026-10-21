// SERVER-ONLY. Rank worldwide trending lists from L2 wind and persist the
// warm bundle. Called at the end of warm-wind (cron + GH Actions). Serve
// paths only *read* the bundle — they must not recompute on the hot path
// unless the warm row is missing/stale (PR A fallback).

import type { SportMode } from "@/components/providers/sport-mode-provider";
import { getAllSpots } from "@/lib/spots-db";
import {
  rankTrendingToday,
  rankTrendingWorldwide,
} from "@/lib/trending-rank";
import {
  writeTrendingWarmBundle,
  type TrendingWarmBundle,
} from "@/lib/trending-warm-cache";
import { TRENDING_COUNT } from "@/lib/trending-window";
import { fetchCachedWindForecasts } from "@/lib/wind-api";

const SPORTS: SportMode[] = ["kite", "wing", "windsurf"];

export interface ComputeTrendingWarmResult {
  wrote: boolean;
  forecastCount: number;
  spotCount: number;
  todayCount: number;
  bySport: Record<SportMode, number>;
  durationMs: number;
}

/**
 * Read L2 forecasts (fresh + stale, no Open-Meteo), rank homepage + per-sport
 * lists, and upsert the warm bundle. Safe to call after a partial warm —
 * ranking uses whatever L2 already holds.
 */
export async function computeAndStoreTrendingWarm(): Promise<ComputeTrendingWarmResult> {
  const startedAt = Date.now();
  const spots = await getAllSpots();
  const forecasts = await fetchCachedWindForecasts(spots, {
    backgroundRefresh: false,
  });

  const today = rankTrendingToday(spots, forecasts, TRENDING_COUNT);
  const bySport = {} as TrendingWarmBundle["bySport"];
  for (const sport of SPORTS) {
    bySport[sport] = rankTrendingWorldwide(spots, forecasts, sport);
  }

  const wrote = await writeTrendingWarmBundle({
    computedAt: Date.now(),
    today,
    bySport,
  });

  return {
    wrote,
    forecastCount: forecasts.size,
    spotCount: spots.length,
    todayCount: today.length,
    bySport: {
      kite: bySport.kite.length,
      wing: bySport.wing.length,
      windsurf: bySport.windsurf.length,
    },
    durationMs: Date.now() - startedAt,
  };
}
