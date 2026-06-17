// src/app/api/flights/warm-origin/route.ts
// POST /api/flights/warm-origin
// Body: { origin: string }
//
// On-demand L2 warm for a single origin against the top-20 climatology
// destinations. Called fire-and-forget from the /deals client when a batch
// request returns all-null (cold origin). Skips immediately if the origin
// has any rows in L2 cached within the last 23 hours — guards against
// concurrent or repeat triggers without adding a separate tracking table.
//
// Warms the X window only (today+30 → today+37) — same as the daily cron
// and the /deals FLEX default — so the next /deals visit hits L2 for all
// cards. Does not guard with CRON_SECRET; this endpoint is idempotent and
// non-destructive. The 23h recency check is the rate limiter.

import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { KITE_SPOTS } from "@/lib/spots-data";
import { rankSpotsByClimatology } from "@/lib/scoring";
import { fetchCheapestPrice } from "@/lib/flight-api";
import { setCachedPrice, type RouteKey } from "@/lib/flight-cache";
import { createServiceClient } from "@/lib/supabase/server";
import { checkWarmRateLimit } from "@/lib/warm-rate-limiter";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const TOP_DEST_COUNT = 20;
const REQUEST_DELAY_MS = 200;

const BodySchema = z.object({
  origin: z.string().transform((v) => v.trim().toUpperCase()),
});

function formatYmd(d: Date): string {
  return d.toISOString().slice(0, 10);
}

function addDays(d: Date, days: number): Date {
  const out = new Date(d);
  out.setUTCDate(out.getUTCDate() + days);
  return out;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function isAlreadyWarm(origin: string): Promise<boolean> {
  try {
    const supabase = createServiceClient();
    const threshold = new Date(Date.now() - 23 * 60 * 60 * 1000).toISOString();
    const { count, error } = await supabase
      .from("flight_price_cache")
      .select("route_key", { count: "exact", head: true })
      .eq("origin", origin)
      .gt("fetched_at", threshold)
      .limit(1);
    if (error) return false;
    return (count ?? 0) > 0;
  } catch {
    return false;
  }
}

export async function POST(request: NextRequest): Promise<NextResponse> {
  // Per-IP cap on distinct-origin warms — each warm fans out to ~20 paid
  // Duffel lookups, so this blunts quota-burning abuse the 23h check can't.
  const ip =
    request.headers.get("x-forwarded-for")?.split(",")[0].trim() ??
    request.headers.get("x-real-ip") ??
    "unknown";
  const rate = checkWarmRateLimit(ip);
  if (!rate.allowed) {
    return NextResponse.json(
      { error: "rate_limited", retryAfter: rate.retryAfter },
      { status: 429, headers: { "Retry-After": String(rate.retryAfter ?? 3600) } },
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "invalid_json" }, { status: 400 });
  }

  const parsed = BodySchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "invalid_params" }, { status: 400 });
  }

  const { origin } = parsed.data;

  if (!/^[A-Z]{2,3}$/.test(origin)) {
    return NextResponse.json({ error: "invalid_origin" }, { status: 400 });
  }

  if (await isAlreadyWarm(origin)) {
    return NextResponse.json({ skipped: true, reason: "already_warm", origin });
  }

  const today = new Date();
  const depart = formatYmd(addDays(today, 30));
  const returnDate = formatYmd(addDays(today, 37));

  const currentMonth = today.getUTCMonth() + 1;

  // Oversample to account for same-airport and duplicate IATA skips.
  const ranked = rankSpotsByClimatology(KITE_SPOTS, currentMonth, "kite").slice(
    0,
    TOP_DEST_COUNT * 2,
  );
  const seen = new Set<string>();
  const destinations: string[] = [];
  for (const spot of ranked) {
    const iata = spot.nearestAirport?.toUpperCase().trim();
    if (!iata || iata === origin) continue;
    if (seen.has(iata)) continue;
    seen.add(iata);
    destinations.push(iata);
    if (destinations.length >= TOP_DEST_COUNT) break;
  }

  let succeeded = 0;
  let failed = 0;

  for (let i = 0; i < destinations.length; i++) {
    const dest = destinations[i];
    try {
      const result = await fetchCheapestPrice(origin, dest, depart, returnDate, 1, "USD");
      if (result.price) {
        const key: RouteKey = {
          origin,
          destination: dest,
          depart,
          returnDate,
          currency: "USD",
        };
        await setCachedPrice(key, result.price);
        succeeded++;
      } else {
        failed++;
      }
    } catch (err) {
      failed++;
      console.warn(
        `[warm-origin] route_failed origin=${origin} dest=${dest} msg=${
          err instanceof Error ? err.message : "unknown"
        }`,
      );
    }
    if (i < destinations.length - 1) await sleep(REQUEST_DELAY_MS);
  }

  return NextResponse.json({ origin, attempted: destinations.length, succeeded, failed });
}
