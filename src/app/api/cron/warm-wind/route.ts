// Time-boxed refresh of wind_forecast_cache (L2). Open-Meteo fetches run
// here — never on page render. Missing/expired rows first, stalest first, so
// each run continues where the last left off without stored cursor state.
// Rows that are still fresh are SKIPPED: rewriting them burned the Supabase
// free-tier Disk IO budget (2026-11).
//
// Auth: CRON_SECRET bearer (see cron-auth.ts). NOT scheduled in vercel.json:
// GitHub Actions warm-wind.yml is the only scheduled warmer. Running both on
// the same schedule doubled the trending rebuilds and rewrote fresh rows.
// This endpoint stays for manual runs.

import { NextRequest, NextResponse } from "next/server";
import { authorizeCron } from "@/lib/cron-auth";
import { getAllSpots } from "@/lib/spots-db";
import {
  fetchSpotForecastShared,
  SPOT_REFRESH_CONCURRENCY,
  WindWriteBuffer,
} from "@/lib/wind-api";
import { createServiceClient } from "@/lib/supabase/server";
import { computeAndStoreTrendingWarm } from "@/lib/trending-warm-compute";
import { WIND_DB_TIMEOUT_MS } from "@/lib/wind-cache";
import type { KiteSpot } from "@/types";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** Leave headroom inside maxDuration=60 for the trending-list write. */
const TIME_BUDGET_MS = 45_000;
const ROUTE_SPOT_CAP = 120;

/** Missing or expired spots, missing first then stalest first. Fresh rows are dropped. */
async function planStaleSpots(spots: KiteSpot[]): Promise<KiteSpot[]> {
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
    return decorated.filter((d) => d.tier < 2).map((d) => d.spot);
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
  const plan = (await planStaleSpots(allSpots)).slice(0, cap);

  let nextIndex = 0;
  let attempted = 0;
  let succeeded = 0;
  let failed = 0;
  const writer = new WindWriteBuffer();

  async function worker(): Promise<void> {
    while (Date.now() - startedAt < TIME_BUDGET_MS && nextIndex < plan.length) {
      const spot = plan[nextIndex++];
      attempted += 1;
      try {
        const { hourly, owner } = await fetchSpotForecastShared(spot);
        if (hourly.length > 0) {
          if (owner) writer.add(spot.id, hourly);
          succeeded += 1;
        } else {
          failed += 1;
        }
      } catch {
        failed += 1;
      }
    }
  }

  await Promise.all(
    Array.from({ length: SPOT_REFRESH_CONCURRENCY }, () => worker()),
  );
  await writer.flush();

  // Precompute the homepage + /api/trending card lists into one small L2 row
  // so render paths never scan ~725 forecast payloads. Skipped when this run
  // wrote nothing: the inputs are unchanged, and the rebuild reads every
  // spot's forecast (the single most expensive query in the database).
  let trending: Awaited<ReturnType<typeof computeAndStoreTrendingWarm>> | null =
    null;
  try {
    if (succeeded > 0) trending = await computeAndStoreTrendingWarm();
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
