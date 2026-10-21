// Vercel Cron: time-boxed refresh of wind_forecast_cache (L2).
// Open-Meteo fetches run here — never on page render. Stalest rows first so
// each run continues where the last left off without stored cursor state.
//
// Auth: CRON_SECRET bearer (see cron-auth.ts). GitHub Actions warm-wind.yml
// remains the primary warmer on Hobby (2/day cron cap); this endpoint supports
// manual runs and teams on Pro+ with more cron slots.

import { NextRequest, NextResponse } from "next/server";
import { authorizeCron } from "@/lib/cron-auth";
import { getAllSpots } from "@/lib/spots-db";
import { refreshOneSpotForecast, SPOT_REFRESH_CONCURRENCY } from "@/lib/wind-api";
import { createServiceClient } from "@/lib/supabase/server";
import { computeAndStoreTrendingWarm } from "@/lib/trending-warm-compute";
import { WIND_DB_TIMEOUT_MS } from "@/lib/wind-cache";
import type { KiteSpot } from "@/types";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** Leave headroom inside maxDuration=60 for the trending-list write. */
const TIME_BUDGET_MS = 45_000;
const ROUTE_SPOT_CAP = 120;

async function sortStalestFirst(spots: KiteSpot[]): Promise<KiteSpot[]> {
  if (spots.length === 0) return spots;
  try {
    const supabase = createServiceClient();
    const ids = spots.map((s) => s.id);
    const meta = new Map<string, { fetchedAt: number; expired: boolean }>();
    const CHUNK = 100;
    const now = Date.now();
    for (let i = 0; i < ids.length; i += CHUNK) {
      const slice = ids.slice(i, i + CHUNK);
      const { data, error } = await supabase
        .from("wind_forecast_cache")
        .select("spot_id, fetched_at, expires_at")
        .in("spot_id", slice)
        .abortSignal(AbortSignal.timeout(WIND_DB_TIMEOUT_MS));
      if (error) {
        console.warn(`[warm-wind] recency_lookup_error msg=${error.message}`);
        return spots;
      }
      for (const row of data ?? []) {
        const r = row as { spot_id: string; fetched_at: string; expires_at: string };
        const fetchedAt = new Date(r.fetched_at).getTime() || 0;
        const expiresAt = new Date(r.expires_at).getTime();
        meta.set(r.spot_id, {
          fetchedAt,
          expired: Number.isNaN(expiresAt) || expiresAt <= now,
        });
      }
    }
    const decorated = spots.map((spot) => {
      const m = meta.get(spot.id);
      const tier = !m ? 0 : m.expired ? 1 : 2;
      return { spot, tier, fetchedAt: m?.fetchedAt ?? 0 };
    });
    decorated.sort((a, b) => a.tier - b.tier || a.fetchedAt - b.fetchedAt);
    return decorated.map((d) => d.spot);
  } catch (err) {
    const msg = err instanceof Error ? err.message : "unknown";
    console.warn(`[warm-wind] recency_lookup_exception msg=${msg}`);
    return spots;
  }
}

async function handle(request: NextRequest): Promise<NextResponse> {
  const auth = authorizeCron(request);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  const startedAt = Date.now();
  const url = new URL(request.url);
  const limitParam = url.searchParams.get("limit");
  const userLimit = limitParam ? Math.max(0, parseInt(limitParam, 10) || 0) : null;
  const cap = userLimit ? Math.min(userLimit, ROUTE_SPOT_CAP) : ROUTE_SPOT_CAP;

  const allSpots = await getAllSpots();
  const plan = (await sortStalestFirst(allSpots)).slice(0, cap);

  let nextIndex = 0;
  let attempted = 0;
  let succeeded = 0;
  let failed = 0;

  async function worker(): Promise<void> {
    while (Date.now() - startedAt < TIME_BUDGET_MS && nextIndex < plan.length) {
      const spot = plan[nextIndex++];
      attempted += 1;
      try {
        const hourly = await refreshOneSpotForecast(spot);
        if (hourly.length > 0) succeeded += 1;
        else failed += 1;
      } catch {
        failed += 1;
      }
    }
  }

  await Promise.all(
    Array.from({ length: SPOT_REFRESH_CONCURRENCY }, () => worker()),
  );

  // Precompute the homepage + /api/trending card lists into one small L2 row
  // so render paths never scan ~725 forecast payloads.
  let trending: Awaited<ReturnType<typeof computeAndStoreTrendingWarm>> | null =
    null;
  try {
    trending = await computeAndStoreTrendingWarm();
  } catch (err) {
    const msg = err instanceof Error ? err.message : "unknown";
    console.warn(`[warm-wind] trending_compute_failed msg=${msg}`);
  }

  const durationMs = Date.now() - startedAt;
  console.log(
    `[warm-wind] attempted=${attempted}/${plan.length} ok=${succeeded} fail=${failed} ms=${durationMs} trending_wrote=${trending?.wrote ?? false}`,
  );

  return NextResponse.json({
    planned: plan.length,
    attempted,
    succeeded,
    failed,
    skippedForTime: Math.max(0, plan.length - attempted),
    durationMs,
    timeBudgetMs: TIME_BUDGET_MS,
    concurrency: SPOT_REFRESH_CONCURRENCY,
    cap,
    trending,
  });
}

export async function GET(request: NextRequest): Promise<NextResponse> {
  return handle(request);
}

export async function POST(request: NextRequest): Promise<NextResponse> {
  return handle(request);
}
