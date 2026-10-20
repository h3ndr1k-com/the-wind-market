// GET /api/trending — worldwide windiest fly-to spots right now (≥4★).
// Ranked cards are cached in-memory for ~24h per sport (see trending-cache.ts).
// Wind reads prefer L2 cache (warm-wind cron); cold path live-fetches a capped
// climatology candidate set only on a trending cache miss.

import { NextResponse } from "next/server";
import { z } from "zod";
import { getAllSpots } from "@/lib/spots-db";
import {
  fetchAllWindForecasts,
  fetchCachedWindForecasts,
} from "@/lib/wind-api";
import { filterFlyToDestinations } from "@/lib/fly-to-spots";
import { buildTrendingPollOrder } from "@/lib/trending-poll-pool";
import { rankTrendingWorldwide } from "@/lib/trending-rank";
import {
  getCachedTrendingCards,
  setCachedTrendingCards,
  TRENDING_CACHE_TTL_MS,
} from "@/lib/trending-cache";
import { TRENDING_COUNT } from "@/lib/trending-window";
import type { SportMode } from "@/components/providers/sport-mode-provider";
import type { HourlyWind } from "@/types";

export const dynamic = "force-dynamic";

// Matches /api/wind MAX_SPOT_IDS — cold-path Open-Meteo budget for one request.
const COLD_LIVE_FETCH_CAP = 50;
/** Cap cold Open-Meteo fill so /api/trending cannot hang soft-nav / clients. */
const COLD_LIVE_TIMEOUT_MS = 8_000;

const Query = z.object({
  sport: z.enum(["kite", "wing", "windsurf"]).optional(),
});

const CACHE_MAX_AGE_SEC = Math.floor(TRENDING_CACHE_TTL_MS / 1000);

async function computeTrendingCards(sport: SportMode) {
  const spots = await getAllSpots();
  const forecasts = await fetchCachedWindForecasts(spots);
  let cards = rankTrendingWorldwide(spots, forecasts, sport);

  // Cold cache: live-fetch the month's typically windiest fly-to spots, then
  // re-rank by live Wind Value so Trending still works without L2.
  // Bound the Open-Meteo fan-out so a cold miss cannot hang clients ~1 min.
  if (cards.length < TRENDING_COUNT) {
    const flyTo = filterFlyToDestinations(spots);
    const candidates = buildTrendingPollOrder(flyTo).slice(0, COLD_LIVE_FETCH_CAP);
    const needFetch = candidates.filter((s) => {
      const h = forecasts.get(s.id);
      return !h || h.length === 0;
    });
    if (needFetch.length > 0) {
      const live = await Promise.race([
        fetchAllWindForecasts(needFetch),
        new Promise<null>((resolve) =>
          setTimeout(() => resolve(null), COLD_LIVE_TIMEOUT_MS),
        ),
      ]);
      if (live) {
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
  }

  return cards;
}

export async function GET(request: Request) {
  const url = new URL(request.url);
  const parsed = Query.safeParse(Object.fromEntries(url.searchParams.entries()));
  if (!parsed.success) {
    return NextResponse.json(
      { error: "invalid_params", details: parsed.error.flatten().fieldErrors },
      { status: 400 },
    );
  }

  try {
    const sport = (parsed.data.sport ?? "kite") as SportMode;
    const cached = getCachedTrendingCards(sport);
    const cards = cached?.cards ?? (await computeTrendingCards(sport));

    if (cards.length === 0) {
      return NextResponse.json({ cards: [], computedAt: Date.now() }, {
        headers: { "Cache-Control": "no-store" },
      });
    }

    if (!cached) {
      setCachedTrendingCards(sport, cards);
    }

    const computedAt = cached?.computedAt ?? Date.now();
    const ageSec = Math.max(0, Math.floor((Date.now() - computedAt) / 1000));

    return NextResponse.json(
      { cards, computedAt },
      {
        headers: {
          "Cache-Control": `public, max-age=${CACHE_MAX_AGE_SEC}, stale-while-revalidate=3600`,
          "X-Trending-Cache": cached ? "hit" : "miss",
          "X-Trending-Cache-Age-Sec": String(ageSec),
          "X-Trending-Cache-TTL-Sec": String(CACHE_MAX_AGE_SEC),
        },
      },
    );
  } catch (error) {
    console.error(
      "Trending API error:",
      error instanceof Error ? error.message : "Unknown error",
    );
    return NextResponse.json(
      { error: "Failed to load trending spots" },
      { status: 500 },
    );
  }
}
