// src/app/api/flights/prices/batch/route.ts
// POST /api/flights/prices/batch
//
// Body: { routes: [{ origin, destination, depart, returnDate?, adults? }], currency }
// Returns: { prices: { [clientRouteKey]: FlightPrice | null }, source: "l2" }
//
// L2-only batch read. Cache misses come back as null — the client should
// fall back to the per-route /api/flights/price endpoint for those (which
// goes through the L1 → L2 → Duffel ladder). The L2 daily-warm cron
// (vercel.json: "0 4 * * *") populates this cache, so the common path is
// "all 30 routes resolved in a single Supabase query."
//
// We don't hit Duffel from here — that would let a /deals page-load
// cascade into N×Duffel calls and clobber the rate limiter. Misses stay
// the fallback's problem.

import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getCachedPricesBatch, type RouteKey } from "@/lib/flight-cache";
import type { FlightPrice } from "@/types";

const RouteSchema = z.object({
  origin: z.string().regex(/^[A-Z]{2,3}$/),
  destination: z.string().regex(/^[A-Z]{2,3}$/),
  depart: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  returnDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  adults: z.coerce.number().int().min(1).max(9).default(1),
});

const BodySchema = z.object({
  routes: z.array(RouteSchema).max(100),
  currency: z.string().length(3).toUpperCase().default("USD"),
});

// Mirrors the client-side routeKey() in useFlightPricesBatch.ts so the
// client can look up each result without re-deriving the mapping.
function clientRouteKey(r: { origin: string; destination: string; depart: string }): string {
  return `${r.origin.toUpperCase()}:${r.destination.toUpperCase()}:${r.depart}`;
}

export async function POST(request: NextRequest): Promise<NextResponse> {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "invalid_json" }, { status: 400 });
  }

  const parsed = BodySchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "invalid_params", details: parsed.error.flatten().fieldErrors },
      { status: 400 },
    );
  }

  const { routes, currency } = parsed.data;

  const cacheRoutes: RouteKey[] = routes.map((r) => ({
    origin: r.origin,
    destination: r.destination,
    depart: r.depart,
    returnDate: r.returnDate,
    currency,
  }));

  const hits = await getCachedPricesBatch(cacheRoutes);

  // Build response map keyed by the client's compact routeKey form.
  // null means cache miss → client falls back to /api/flights/price.
  const prices: Record<string, FlightPrice | null> = {};
  for (const r of routes) {
    const ckey = clientRouteKey(r);
    const cacheKey = [
      r.origin.toUpperCase(),
      r.destination.toUpperCase(),
      r.depart,
      r.returnDate ?? "OW",
      currency,
    ].join("|");
    prices[ckey] = hits.get(cacheKey) ?? null;
  }

  return NextResponse.json({ prices, source: "l2" }, {
    headers: { "Cache-Control": "private, max-age=60" },
  });
}
