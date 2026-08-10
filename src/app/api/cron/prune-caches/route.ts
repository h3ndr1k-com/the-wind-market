// src/app/api/cron/prune-caches/route.ts
// Vercel Cron endpoint: soft-prune expired/old flight cache rows nightly.
//
// Auth: same shape as /api/alerts/check and /api/cron/warm-prices —
//   - `Authorization: Bearer ${CRON_SECRET}` (manual + Vercel when secret set), OR
//   - `x-vercel-cron: 1` (Vercel auto-adds this when no secret is configured).
//
// Calls `public.prune_expired_flight_caches()` (migration 017) via service_role.
// Retention (never deletes fresh rows):
//   flight_price_cache:     expires_at < now() - 7 days
//   flight_prices:          fetched_at < now() - 7 days
//   flight_price_history:   fetched_at < now() - 90 days

import { NextRequest, NextResponse } from "next/server";
import { createServiceClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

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

  try {
    const supabase = createServiceClient();
    const { data, error } = await supabase.rpc("prune_expired_flight_caches");

    if (error) {
      console.error("[prune-caches] rpc_failed:", error.message);
      return NextResponse.json(
        { error: "prune_failed", message: error.message },
        { status: 500 },
      );
    }

    console.log(
      `[prune-caches] done deleted=${JSON.stringify(data)} ms=${Date.now() - startedAt}`,
    );

    return NextResponse.json({
      ok: true,
      deleted: data,
      durationMs: Date.now() - startedAt,
    });
  } catch (err) {
    console.error(
      "[prune-caches] cron_failed:",
      err instanceof Error ? err.message : err,
    );
    return NextResponse.json(
      {
        error: "cron_failed",
        message: err instanceof Error ? err.message : "unknown",
      },
      { status: 500 },
    );
  }
}

export async function GET(request: NextRequest): Promise<NextResponse> {
  return handle(request);
}

export async function POST(request: NextRequest): Promise<NextResponse> {
  return handle(request);
}
