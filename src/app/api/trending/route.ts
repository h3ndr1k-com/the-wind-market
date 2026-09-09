// GET /api/trending — worldwide windiest fly-to spots right now (≥4★).
// Prefer cache-only wind (warm-wind cron keeps L2 hot). When the cache is cold
// (zero-config / no Supabase), live-fetch a capped climatology candidate set
// so the homepage still fills with real current wind.

import { NextResponse } from "next/server";
import { z } from "zod";
import { getAllSpots } from "@/lib/spots-db";
import {
  fetchAllWindForecasts,
  fetchCachedWindForecasts,
} from "@/lib/wind-api";
import { filterFlyToDestinations } from "@/lib/fly-to-spots";
import { rankSpotsByClimatology } from "@/lib/scoring";
import { rankTrendingWorldwide } from "@/lib/trending-rank";
import { TRENDING_COUNT } from "@/lib/trending-window";
import type { SportMode } from "@/components/providers/sport-mode-provider";
import type { HourlyWind } from "@/types";

export const dynamic = "force-dynamic";

// Matches /api/wind MAX_SPOT_IDS — cold-path Open-Meteo budget for one request.
const COLD_LIVE_FETCH_CAP = 50;

const Query = z.object({
  sport: z.enum(["kite", "wing", "windsurf"]).optional(),
});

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
    const spots = await getAllSpots();
    const forecasts = await fetchCachedWindForecasts(spots);
    let cards = rankTrendingWorldwide(spots, forecasts, sport);

    // Cold cache: live-fetch the month's typically windiest fly-to spots, then
    // re-rank by live Wind Value so Trending still works without L2.
    if (cards.length < TRENDING_COUNT) {
      const month = new Date().getUTCMonth() + 1;
      const flyTo = filterFlyToDestinations(spots);
      const candidates = rankSpotsByClimatology(flyTo, month, sport).slice(
        0,
        COLD_LIVE_FETCH_CAP,
      );
      const needFetch = candidates.filter((s) => {
        const h = forecasts.get(s.id);
        return !h || h.length === 0;
      });
      if (needFetch.length > 0) {
        const live = await fetchAllWindForecasts(needFetch);
        const merged = new Map<string, HourlyWind[]>(forecasts);
        for (const [id, hourly] of live) {
          if (hourly.length > 0) merged.set(id, hourly);
        }
        // Also keep any candidates that were already cached.
        for (const s of candidates) {
          const h = forecasts.get(s.id);
          if (h && h.length > 0) merged.set(s.id, h);
        }
        cards = rankTrendingWorldwide(spots, merged, sport);
      }
    }

    return NextResponse.json(
      { cards },
      {
        headers: {
          "Cache-Control": "public, max-age=120, stale-while-revalidate=300",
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
