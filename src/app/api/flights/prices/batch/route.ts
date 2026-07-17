// src/app/api/flights/prices/batch/route.ts
// POST /api/flights/prices/batch
//
// Body: { routes: [{ origin, destination, depart, returnDate?, adults? }], currency }
// Returns: { prices: { [clientRouteKey]: FlightPrice | null }, source: "l2" }
//
// L2 batch read with a Travelpayouts cached-fare fallback. Misses first try
// TP's Data API (free, fast, ~48h-fresh cached fares) and write through to L2;
// only routes TP has never seen come back as null — the client then falls back
// to the per-route /api/flights/price endpoint (L1 → L2 → Duffel ladder).
// The L2 warm cron populates this cache, so the common path is still
// "all 30 routes resolved in a single Supabase query."
//
// We don't hit Duffel from here — that would let a /deals page-load
// cascade into N×Duffel calls and clobber the rate limiter. TP is safe to
// call per-miss (cached data, no per-search cost); Duffel is not.
//
// The TP fallback is skipped when a maxStops cap is set: TP's per-date read
// can't filter by stops, and returning a 2-stop fare into the ":NS" cache
// tier would corrupt the nonstop rows.

import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getCachedPricesBatch, setCachedPrice, type RouteKey } from "@/lib/flight-cache";
import { getCurrentCached, TRAVELPAYOUTS_CONFIGURED } from "@/lib/travelpayouts";
import { convertFlightPrice } from "@/lib/fx-rates";
import { dealInfoFor } from "@/lib/flight-price-history";
import type { FlightPrice } from "@/types";

// Cap concurrent TP lookups per batch call so a 100-route cold batch doesn't
// open 100 sockets at once. TP tolerates bursts; this is politeness, not a
// hard budget like Duffel's.
const TP_FALLBACK_CONCURRENCY = 8;

async function tpFallback(
  r: { origin: string; destination: string; depart: string; returnDate?: string },
): Promise<FlightPrice | null> {
  const tp = await getCurrentCached(r.origin, r.destination, r.depart, r.returnDate);
  if (!tp) return null;
  const price: FlightPrice = {
    amount: tp.value.toFixed(2),
    currency: "USD",
    isRoundTrip: !!r.returnDate,
    deepLinkUrl: tp.ticketLink,
    flightOfferId: "",
    lastTicketingDate: null,
    outboundStops: tp.numConnections,
    ...(r.returnDate ? { returnStops: tp.numConnections } : {}),
  };
  // Write-through so the next batch (and the per-route endpoint) hit L2
  // instead of re-asking TP. Fire-and-forget by design of setCachedPrice.
  void setCachedPrice(
    {
      origin: r.origin,
      destination: r.destination,
      depart: r.depart,
      returnDate: r.returnDate,
      maxStops: null,
    },
    price,
  );
  return price;
}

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
  // Top-level Max Stops preference applied to every route in the batch.
  // Only the nonstop tier (0) carves a separate cache row — see routeKey().
  maxStops: z.coerce.number().int().min(0).max(2).optional(),
});

// Mirrors the client-side routeKey() in useFlightPricesBatch.ts so the
// client can look up each result without re-deriving the mapping. Must stay
// byte-for-byte identical (field order, separators, defaults, three stops
// tiers: bare = uncapped, ":NS" = nonstop, ":CAP1"/":CAP2" = explicit cap).
function clientRouteKey(
  r: {
    origin: string;
    destination: string;
    depart: string;
    returnDate?: string;
    adults?: number;
    currency?: string;
  },
  maxStops?: number,
): string {
  const base = [
    r.origin.toUpperCase(),
    r.destination.toUpperCase(),
    r.depart,
    r.returnDate ?? "",
    r.adults ?? 1,
    (r.currency ?? "").toUpperCase(),
  ].join(":");
  if (maxStops === 0) return `${base}:NS`;
  if (maxStops === 1 || maxStops === 2) return `${base}:CAP${maxStops}`;
  return base;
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

  const { routes, currency, maxStops } = parsed.data;

  // Canonical cache lookup — rows are stored in USD; currency is NOT part of
  // the key, so a EUR/GBP/CAD reader hits the same USD-warmed row. maxStops
  // only carves a separate row for the nonstop tier (see routeKey()).
  const cacheRoutes: RouteKey[] = routes.map((r) => ({
    origin: r.origin,
    destination: r.destination,
    depart: r.depart,
    returnDate: r.returnDate,
    maxStops: maxStops ?? null,
  }));

  const hits = await getCachedPricesBatch(cacheRoutes);

  // TP fallback pass for L2 misses (uncapped-stops tier only — see header).
  const tpResults = new Map<string, FlightPrice>();
  if (maxStops == null && TRAVELPAYOUTS_CONFIGURED) {
    const misses = routes.filter((r) => {
      const key = [r.origin.toUpperCase(), r.destination.toUpperCase(), r.depart, r.returnDate ?? "OW"].join("|");
      return !hits.get(key);
    });
    for (let i = 0; i < misses.length; i += TP_FALLBACK_CONCURRENCY) {
      const chunk = misses.slice(i, i + TP_FALLBACK_CONCURRENCY);
      const results = await Promise.all(
        chunk.map(async (r) => {
          try {
            return { r, price: await tpFallback(r) };
          } catch (err) {
            // Auth failures from TP throw on purpose; a batch read shouldn't
            // 500 the whole page over the fallback rail. Log and miss.
            console.warn(
              "[batch] tp_fallback_error:",
              err instanceof Error ? err.message : "unknown",
            );
            return { r, price: null };
          }
        }),
      );
      for (const { r, price } of results) {
        if (!price) continue;
        const key = [r.origin.toUpperCase(), r.destination.toUpperCase(), r.depart, r.returnDate ?? "OW"].join("|");
        tpResults.set(key, price);
      }
    }
  }

  // Build the response keyed by the client's compact routeKey form, converting
  // each cached USD price into the requested display currency at the boundary.
  // null = miss → client falls back to the per-route /api/flights/price endpoint.
  // Deal info (median90d/sampleCount/isDeal/discountPct) is computed here too so
  // the $-value icons + deal border render identically to the per-route path —
  // without it, L2-cache-hit cards lost the median and mis-rendered the tier.
  const entries = await Promise.all(
    routes.map(async (r): Promise<[string, FlightPrice | null]> => {
      const cacheKeySuffix =
        maxStops === 0 ? "|NS" : maxStops === 1 || maxStops === 2 ? `|CAP${maxStops}` : "";
      const cacheKey =
        [
          r.origin.toUpperCase(),
          r.destination.toUpperCase(),
          r.depart,
          r.returnDate ?? "OW",
        ].join("|") + cacheKeySuffix;
      const bareKey = [
        r.origin.toUpperCase(),
        r.destination.toUpperCase(),
        r.depart,
        r.returnDate ?? "OW",
      ].join("|");
      const usd = hits.get(cacheKey) ?? (maxStops == null ? tpResults.get(bareKey) : undefined);
      if (!usd) return [clientRouteKey(r, maxStops), null];
      const deal = await dealInfoFor(r.origin, r.destination, parseFloat(usd.amount));
      const display = await convertFlightPrice(
        { ...usd, median90d: deal.median90d ?? undefined },
        currency,
      );
      const value: FlightPrice = {
        ...display,
        amountUsd: parseFloat(usd.amount),
        median90d: display.median90d ?? null,
        sampleCount: deal.sampleCount,
        isDeal: deal.isDeal,
        discountPct: deal.discountPct,
      };
      return [clientRouteKey(r, maxStops), value];
    }),
  );
  const prices: Record<string, FlightPrice | null> = Object.fromEntries(entries);

  return NextResponse.json({ prices, source: "l2" }, {
    headers: { "Cache-Control": "private, max-age=60" },
  });
}
