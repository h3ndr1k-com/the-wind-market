// src/app/api/cron/warm-wind/route.ts
// Vercel Cron endpoint: pre-warm the L2 (Supabase) wind-forecast cache for
// every spot so /api/destinations responds fast even on a cold start.
//
// Auth: same shape as /api/cron/warm-prices —
//   - `Authorization: Bearer ${CRON_SECRET}`, OR
//   - `x-vercel-cron: 1` (Vercel-added when no secret configured).
//
// Schedule (set in Vercel cron config or vercel.json): every 30 min.
// Wind data freshness > 30 min isn't materially useful and Open-Meteo's
// in-memory L1 cache (wind-api.ts CACHE_TTL) is already 30 min.
//
// Be polite to Open-Meteo: batch size 5 + 200ms pacing (inherits from
// fetchAllWindForecasts). With 416 spots that's ~83 batches × 200ms ≈ 17s
// of pacing, comfortably inside the 60s Vercel function timeout.

import { NextRequest, NextResponse } from "next/server";
import { KITE_SPOTS } from "@/lib/spots-data";
import { fetchAllWindForecasts } from "@/lib/wind-api";

export const dynamic = "force-dynamic";
// 300s (Fluid Compute ceiling on Hobby): warming the full 416-spot set from
// Vercel exceeded the old 60s cap — the GH Actions run 504'd mid-fan-out.
// The workflow also chunks via offset/limit so no single call needs the full
// set, but the headroom keeps a slow-Open-Meteo day from killing a chunk.
export const maxDuration = 300;

function authorized(request: NextRequest): boolean {
  const secret = process.env.CRON_SECRET;
  const header = request.headers.get("authorization") ?? "";
  if (secret) return header === `Bearer ${secret}`;
  return request.headers.get("x-vercel-cron") === "1";
}

async function handle(request: NextRequest): Promise<NextResponse> {
  if (!authorized(request)) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  const startedAt = Date.now();
  const url = new URL(request.url);
  // offset/limit window into the spot list so callers can chunk the warm
  // across multiple requests, each comfortably inside the function timeout.
  const limitParam = url.searchParams.get("limit");
  const offsetParam = url.searchParams.get("offset");
  const userLimit = limitParam ? Math.max(0, parseInt(limitParam, 10) || 0) : null;
  const offset = offsetParam ? Math.max(0, parseInt(offsetParam, 10) || 0) : 0;
  const spots = KITE_SPOTS.slice(offset, userLimit ? offset + userLimit : undefined);

  let succeeded = 0;
  let failed = 0;

  // fetchAllWindForecasts already handles batching + L2 write-through. By
  // calling it with the full spot set we get one orchestrated fan-out that
  // populates both layers; the L2 write happens inside fetchBatch.
  try {
    const results = await fetchAllWindForecasts(spots);
    for (const spot of spots) {
      const hourly = results.get(spot.id);
      if (hourly && hourly.length > 0) succeeded += 1;
      else failed += 1;
    }
  } catch (err) {
    console.warn(
      `[warm-wind] fetch_failed msg=${err instanceof Error ? err.message : "unknown"}`,
    );
    return NextResponse.json(
      {
        error: "fetch_failed",
        attempted: spots.length,
        succeeded,
        failed: spots.length - succeeded,
        durationMs: Date.now() - startedAt,
      },
      { status: 502 },
    );
  }

  return NextResponse.json({
    attempted: spots.length,
    succeeded,
    failed,
    durationMs: Date.now() - startedAt,
  });
}

export async function GET(request: NextRequest): Promise<NextResponse> {
  return handle(request);
}

export async function POST(request: NextRequest): Promise<NextResponse> {
  return handle(request);
}
