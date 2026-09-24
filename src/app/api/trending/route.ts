// GET /api/trending — 10 windiest worldwide fly-to spots, cached 3 days.

import { NextResponse } from "next/server";
import { z } from "zod";
import { TRENDING_CACHE_TTL_MS } from "@/lib/trending-cache";
import { resolveTrendingCards } from "@/lib/trending-load";
import type { SportMode } from "@/components/providers/sport-mode-provider";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const Query = z.object({
  sport: z.enum(["kite", "wing", "windsurf"]).optional(),
});

const CACHE_MAX_AGE_SEC = Math.floor(TRENDING_CACHE_TTL_MS / 1000);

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
    const { cards, computedAt, source } = await resolveTrendingCards(sport);
    const ageSec = Math.max(
      0,
      Math.floor((Date.now() - computedAt) / 1000),
    );
    return NextResponse.json(
      { cards, computedAt },
      {
        headers: {
          "Cache-Control": `public, max-age=${CACHE_MAX_AGE_SEC}, stale-while-revalidate=3600`,
          "X-Trending-Cache": source,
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
