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
import { computeAndStoreTrendingWarm } from "@/lib/trending-warm-compute";
import { planWarm, runWindWarm } from "@/lib/wind-warm";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** Leave headroom inside maxDuration=60 for the trending-list write. */
const TIME_BUDGET_MS = 45_000;
const ROUTE_SPOT_CAP = 120;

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
  let plan;
  try {
    plan = (await planWarm(allSpots)).plan.slice(0, cap);
  } catch (err) {
    const msg = err instanceof Error ? err.message : "unknown";
    console.warn(`[warm-wind] plan_failed msg=${msg}`);
    return NextResponse.json({ error: "plan_failed" }, { status: 503 });
  }

  const run = await runWindWarm(plan, { deadlineAt: startedAt + TIME_BUDGET_MS });
  const succeeded = run.written;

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
    `[warm-wind] attempted=${run.attempted}/${plan.length} written=${run.written} fetch_fail=${run.fetchFailed} write_fail=${run.writeFailed} stop=${run.stoppedReason} ms=${durationMs} trending_wrote=${trending?.wrote ?? false}`,
  );

  return NextResponse.json({
    ...run,
    succeeded,
    skippedForTime: Math.max(0, plan.length - run.attempted),
    durationMs,
    timeBudgetMs: TIME_BUDGET_MS,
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
