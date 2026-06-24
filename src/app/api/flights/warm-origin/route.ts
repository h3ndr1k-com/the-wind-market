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
import { setCachedPrice } from "@/lib/flight-cache";
import { createServiceClient } from "@/lib/supabase/server";
import { checkWarmRateLimit } from "@/lib/warm-rate-limiter";
import { dealsFirstPaintWindows } from "@/lib/warm-windows";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const TOP_DEST_COUNT = 20;
// /deals only prices its first PREFETCH_LIMIT (12) destinations on the default
// load, so warming the first-paint window for that many keeps the on-demand
// Duffel fan-out bounded while still covering every visible card.
const DEALS_DEST_COUNT = 12;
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
  const xDepart = formatYmd(addDays(today, 30));
  const xReturn = formatYmd(addDays(today, 37));
  const currentMonth = today.getUTCMonth() + 1;

  // The homepage trending cards read the X window (today+30 → today+37) keyed by
  // each spot's nearestAirport; /deals reads each destination cluster's
  // first-paint window keyed by representativeAirport (a commercial hub that can
  // differ from nearestAirport). Warm BOTH so a cold origin lands on cache for
  // whichever page the visitor opens next.
  const seen = new Set<string>();
  const routes: Array<{ destination: string; depart: string; returnDate: string }> = [];
  const pushRoute = (destination: string, depart: string, returnDate: string) => {
    const iata = destination.toUpperCase().trim();
    if (!iata || iata === origin) return;
    const k = `${iata}|${depart}|${returnDate}`;
    if (seen.has(k)) return;
    seen.add(k);
    routes.push({ destination: iata, depart, returnDate });
  };

  // (a) Homepage X window — top climatology spots by nearestAirport.
  const ranked = rankSpotsByClimatology(KITE_SPOTS, currentMonth, "kite").slice(
    0,
    TOP_DEST_COUNT * 2,
  );
  let homepageCount = 0;
  for (const spot of ranked) {
    const iata = spot.nearestAirport?.toUpperCase().trim();
    if (!iata) continue;
    pushRoute(iata, xDepart, xReturn);
    if (++homepageCount >= TOP_DEST_COUNT) break;
  }

  // (b) /deals first-paint windows — shared source of truth so warmed keys equal
  // the page's batch read keys (see warm-windows.ts).
  for (const w of dealsFirstPaintWindows(DEALS_DEST_COUNT)) {
    pushRoute(w.destination, w.depart, w.returnDate);
  }

  let succeeded = 0;
  let failed = 0;

  for (let i = 0; i < routes.length; i++) {
    const r = routes[i];
    try {
      const result = await fetchCheapestPrice(
        origin,
        r.destination,
        r.depart,
        r.returnDate,
        1,
        "USD",
      );
      if (result.price) {
        await setCachedPrice(
          {
            origin,
            destination: r.destination,
            depart: r.depart,
            returnDate: r.returnDate,
            currency: "USD",
          },
          result.price,
        );
        succeeded++;
      } else {
        failed++;
      }
    } catch (err) {
      failed++;
      console.warn(
        `[warm-origin] route_failed origin=${origin} dest=${r.destination} msg=${
          err instanceof Error ? err.message : "unknown"
        }`,
      );
    }
    if (i < routes.length - 1) await sleep(REQUEST_DELAY_MS);
  }

  return NextResponse.json({ origin, attempted: routes.length, succeeded, failed });
}
