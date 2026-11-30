// GET /api/trending — worldwide windiest fly-to spots right now (≥4★).
// Prefer the warm-wind precomputed L2 bundle (one small row). Fall back to
// in-memory L1, then PR A batch-read + rank, then last-good.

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
import {
  readTrendingWarmBundle,
  TRENDING_WARM_STALE_FALLBACK_MS,
} from "@/lib/trending-warm-cache";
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

    // 1) Process L1 (same instance, ~24h)
    const cached = getCachedTrendingCards(sport);
    if (cached) {
      return jsonCards(cached.cards, cached.computedAt, "hit");
    }

    // 2) Warm-wind L2 bundle (one small row — never every forecast)
    const warm = await readTrendingWarmBundle();
    const warmCards = warm?.bySport[sport] ?? [];
    if (warm && warmCards.length > 0) {
      setCachedTrendingCards(sport, warmCards);
      return jsonCards(warmCards, warm.computedAt, "warm");
    }

    // 3) PR A fallback: chunked L2 forecast read + rank
    const { cards, readFailed } = await computeTrendingCards(sport);

    if (cards.length === 0) {
      const lastGood = getLastGoodTrendingCards(sport);
      if (lastGood && lastGood.cards.length > 0 && readFailed) {
        return jsonCards(lastGood.cards, lastGood.computedAt, "last-good");
      }
      if (readFailed) {
        const staleWarm = await readTrendingWarmBundle({
          maxStaleMs: TRENDING_WARM_STALE_FALLBACK_MS,
        });
        const staleCards = staleWarm?.bySport[sport] ?? [];
        if (staleCards.length > 0) {
          // Do not setCachedTrendingCards / long Cache-Control — that would
          // mint a fresh 24h L1+CDN lifetime for expired cards and hide a
          // recovered L2 rank until TTL ends. Serve once, then retry.
          return NextResponse.json(
            { cards: staleCards, computedAt: staleWarm!.computedAt },
            {
              headers: {
                "Cache-Control": "no-store",
                "X-Trending-Cache": "stale-warm",
              },
            },
          );
        }
        // Do not look like a calm day: every L2 read failed and there is no
        // last-good list on this instance.
        return NextResponse.json(
          { cards: [], computedAt: Date.now(), error: "trending_read_failed" },
          {
            status: 503,
            headers: {
              "Cache-Control": "no-store",
              "X-Trending-Cache": "read-failed",
            },
          },
        );
      }
      // Honest empty: wind below the floor worldwide.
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
