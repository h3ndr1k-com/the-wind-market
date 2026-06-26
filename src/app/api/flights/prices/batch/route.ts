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
import { convertFlightPrice } from "@/lib/fx-rates";
import { dealInfoFor } from "@/lib/flight-price-history";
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
// client can look up each result without re-deriving the mapping. Must stay
// byte-for-byte identical (field order, separators, defaults).
function clientRouteKey(r: {
  origin: string;
  destination: string;
  depart: string;
  returnDate?: string;
  adults?: number;
  currency?: string;
}): string {
  return [
    r.origin.toUpperCase(),
    r.destination.toUpperCase(),
    r.depart,
    r.returnDate ?? "",
    r.adults ?? 1,
    (r.currency ?? "").toUpperCase(),
  ].join(":");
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

  // Canonical cache lookup — rows are stored in USD; currency is NOT part of
  // the key, so a EUR/GBP/CAD reader hits the same USD-warmed row.
  const cacheRoutes: RouteKey[] = routes.map((r) => ({
    origin: r.origin,
    destination: r.destination,
    depart: r.depart,
    returnDate: r.returnDate,
  }));

  const hits = await getCachedPricesBatch(cacheRoutes);

  // Build the response keyed by the client's compact routeKey form, converting
  // each cached USD price into the requested display currency at the boundary.
  // null = miss → client falls back to the per-route /api/flights/price endpoint.
  // Deal info (median90d/sampleCount/isDeal/discountPct) is computed here too so
  // the $-value icons + deal border render identically to the per-route path —
  // without it, L2-cache-hit cards lost the median and mis-rendered the tier.
  const entries = await Promise.all(
    routes.map(async (r): Promise<[string, FlightPrice | null]> => {
      const cacheKey = [
        r.origin.toUpperCase(),
        r.destination.toUpperCase(),
        r.depart,
        r.returnDate ?? "OW",
      ].join("|");
      const usd = hits.get(cacheKey);
      if (!usd) return [clientRouteKey(r), null];
      const deal = await dealInfoFor(r.origin, r.destination, parseFloat(usd.amount));
      const display = await convertFlightPrice(
        { ...usd, median90d: deal.median90d ?? undefined },
        currency,
      );
      const value: FlightPrice = {
        ...display,
        median90d: display.median90d ?? null,
        sampleCount: deal.sampleCount,
        isDeal: deal.isDeal,
        discountPct: deal.discountPct,
      };
      return [clientRouteKey(r), value];
    }),
  );
  const prices: Record<string, FlightPrice | null> = Object.fromEntries(entries);

  return NextResponse.json({ prices, source: "l2" }, {
    headers: { "Cache-Control": "private, max-age=60" },
  });
}
