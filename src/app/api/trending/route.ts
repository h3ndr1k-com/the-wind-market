// GET /api/trending — worldwide windiest fly-to spots right now (≥4★).
// Ranked cards are cached in-memory for ~24h per sport (see trending-cache.ts).
// Wind reads are cache-only (fresh + stale L2). Bulk refresh is warm-wind cron.

import { NextResponse } from "next/server";
import { z } from "zod";
import { getAllSpots } from "@/lib/spots-db";
import { fetchCachedWindForecasts } from "@/lib/wind-api";
import { rankTrendingWorldwide } from "@/lib/trending-rank";
import {
  getCachedTrendingCards,
  setCachedTrendingCards,
  TRENDING_CACHE_TTL_MS,
} from "@/lib/trending-cache";
import type { SportMode } from "@/components/providers/sport-mode-provider";

export const dynamic = "force-dynamic";

const Query = z.object({
  sport: z.enum(["kite", "wing", "windsurf"]).optional(),
});

const CACHE_MAX_AGE_SEC = Math.floor(TRENDING_CACHE_TTL_MS / 1000);

async function computeTrendingCards(sport: SportMode) {
  const spots = await getAllSpots();
  const forecasts = await fetchCachedWindForecasts(spots, {
    backgroundRefresh: false,
  });
  return rankTrendingWorldwide(spots, forecasts, sport);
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
