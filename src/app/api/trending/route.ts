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
  getLastGoodTrendingCards,
  setCachedTrendingCards,
  TRENDING_CACHE_TTL_MS,
} from "@/lib/trending-cache";
import type { SportMode } from "@/components/providers/sport-mode-provider";
import type { TrendingLiveCard } from "@/lib/trending-rank";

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
  // Empty L2 map on a large catalog is a read failure, not calm weather.
  if (spots.length > 0 && forecasts.size === 0) {
    return { cards: [] as TrendingLiveCard[], readFailed: true };
  }
  return {
    cards: rankTrendingWorldwide(spots, forecasts, sport),
    readFailed: false,
  };
}

function jsonCards(
  cards: TrendingLiveCard[],
  computedAt: number,
  cacheHeader: string,
) {
  const ageSec = Math.max(0, Math.floor((Date.now() - computedAt) / 1000));
  return NextResponse.json(
    { cards, computedAt },
    {
      headers: {
        "Cache-Control": `public, max-age=${CACHE_MAX_AGE_SEC}, stale-while-revalidate=3600`,
        "X-Trending-Cache": cacheHeader,
        "X-Trending-Cache-Age-Sec": String(ageSec),
        "X-Trending-Cache-TTL-Sec": String(CACHE_MAX_AGE_SEC),
      },
    },
  );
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
    if (cached) {
      return jsonCards(cached.cards, cached.computedAt, "hit");
    }

    const { cards, readFailed } = await computeTrendingCards(sport);

    if (cards.length === 0) {
      const lastGood = getLastGoodTrendingCards(sport);
      if (lastGood && lastGood.cards.length > 0 && readFailed) {
        return jsonCards(lastGood.cards, lastGood.computedAt, "last-good");
      }
      // Honest empty (wind below floor) or cold instance with no last-good.
      return NextResponse.json({ cards: [], computedAt: Date.now() }, {
        headers: { "Cache-Control": "no-store" },
      });
    }

    setCachedTrendingCards(sport, cards);
    return jsonCards(cards, Date.now(), "miss");
  } catch (error) {
    console.error(
      "Trending API error:",
      error instanceof Error ? error.message : "Unknown error",
    );
    const sport = (parsed.data.sport ?? "kite") as SportMode;
    const lastGood = getLastGoodTrendingCards(sport);
    if (lastGood && lastGood.cards.length > 0) {
      return jsonCards(lastGood.cards, lastGood.computedAt, "last-good-error");
    }
    return NextResponse.json(
      { error: "Failed to load trending spots" },
      { status: 500 },
    );
  }
}
