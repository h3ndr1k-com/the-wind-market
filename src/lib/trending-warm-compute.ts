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
import {
  readWindForecastsForServe,
  TRENDING_SERVE_PAYLOAD_HOURS,
  WARM_SERVE_READ_BUDGET_MS,
  WARM_SERVE_READ_CHUNK_SIZE,
  WARM_SERVE_READ_CHUNK_TIMEOUT_MS,
  WARM_SERVE_READ_CONCURRENCY,
} from "@/lib/wind-cache";

const SPORTS: SportMode[] = ["kite", "wing", "windsurf"];

export interface ComputeTrendingWarmResult {
  wrote: boolean;
  forecastCount: number;
  spotCount: number;
  todayCount: number;
  bySport: Record<SportMode, number>;
  durationMs: number;
  incomplete: boolean;
}

/**
 * Read L2 forecasts (fresh + stale, no Open-Meteo), rank homepage + per-sport
 * lists, and upsert the warm bundle. Safe to call after a partial warm —
 * ranking uses whatever L2 already holds.
 *
 * Uses a dedicated serve-read profile (≈30s budget, 10-spot chunks, AbortSignal)
 * so the background write can finish even when the tight render budget cannot.
 */
export async function computeAndStoreTrendingWarm(): Promise<ComputeTrendingWarmResult> {
  const startedAt = Date.now();
  const spots = await getAllSpots();
  const served = await readWindForecastsForServe(
    spots.map((s) => s.id),
    48 * 60 * 60 * 1000,
    {
      chunkSize: WARM_SERVE_READ_CHUNK_SIZE,
      budgetMs: WARM_SERVE_READ_BUDGET_MS,
      concurrency: WARM_SERVE_READ_CONCURRENCY,
      chunkTimeoutMs: WARM_SERVE_READ_CHUNK_TIMEOUT_MS,
      // Ranking uses ≤7 days; trim after read (PostgREST cannot slice jsonb
      // arrays in select without a DB function / schema change).
      trimPayloadHours: TRENDING_SERVE_PAYLOAD_HOURS,
    },
  );
  const forecasts = served.forecasts;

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
    incomplete: served.incomplete === true,
  };
}
