// src/app/api/flights/prices/batch/route.ts
// POST /api/flights/prices/batch
//
// Body: { routes: [{ origin, destination, depart, returnDate?, adults? }], currency }
// Returns: { prices: { [clientRouteKey]: FlightPrice | null }, noFlight: clientRouteKey[], source }
//
// CACHE-ONLY discovery read. It never calls a flight provider. Exact-date
// rows win; otherwise the newest real fare for origin → destination → month →
// trip length is returned with its actual checked timestamp and flagged
// `datesApproximate` so the card labels it "est." instead of presenting
// another week's fare as the price for the requested dates. Live refresh is
// a separate, quiet client phase. `noFlight` lists routes whose exact dates
// were last quoted with no bookable fare from any provider; /deals hides a
// destination once every one of its airports is in that list.

import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getDiscoveryPricesBatch, type RouteKey } from "@/lib/flight-cache";
import { cacheRouteKey, clientRouteKey } from "@/lib/route-key";
import { convertFlightPrice } from "@/lib/fx-rates";
import { resolveRouteTypical } from "@/lib/route-typical";
import { trustedClientIdentity } from "@/lib/client-identity";
import { consumeRateLimit } from "@/lib/durable-rate-limit";
import type { FlightPrice } from "@/types";

const RouteSchema = z.object({
  origin: z.string().regex(/^[A-Z]{2,3}$/),
  destination: z.string().regex(/^[A-Z]{2,3}$/),
  depart: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  returnDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  adults: z.coerce.number().int().min(1).max(9).default(1),
  spot: z.string().max(120).optional(),
  candidateRank: z.number().int().min(1).max(100).optional(),
});

const BodySchema = z.object({
  routes: z.array(RouteSchema).max(100),
  currency: z.string().length(3).toUpperCase().default("USD"),
  // Top-level Max Stops preference applied to every route in the batch.
  // Only the nonstop tier (0) carves a separate cache row — see routeKey().
  maxStops: z.coerce.number().int().min(0).max(2).optional(),
  searchId: z.string().max(100).optional(),
});

// No provider spend here, but each call is an unauthenticated service-role
// read of up to 100 routes across a whole month. A deals search makes a
// handful per minute; untrusted callers share one bucket, so it is wider.
const BATCH_PER_MINUTE = 60;
const BATCH_UNTRUSTED_PER_MINUTE = 240;

export async function POST(request: NextRequest): Promise<NextResponse> {
  const identity = trustedClientIdentity(request);
  const rate = await consumeRateLimit(
    `flights:batch:${identity.key}`,
    identity.trusted ? BATCH_PER_MINUTE : BATCH_UNTRUSTED_PER_MINUTE,
    60_000,
  );
  if (!rate.allowed) {
    return NextResponse.json(
      { error: "rate_limited" },
      {
        status: 429,
        headers: {
          "Retry-After": String(rate.retryAfterSec),
          "Cache-Control": "no-store",
        },
      },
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
    return NextResponse.json(
      { error: "invalid_params", details: parsed.error.flatten().fieldErrors },
      { status: 400 },
    );
  }

  const { routes, currency, maxStops, searchId = crypto.randomUUID() } = parsed.data;

  // Canonical cache lookup — rows are stored in USD; currency is NOT part of
  // the key, so a EUR/GBP/CAD reader hits the same USD-warmed row. maxStops
  // only carves a separate row for the nonstop tier (see routeKey()).
  const cacheRoutes: RouteKey[] = routes.map((r) => ({
    origin: r.origin,
    destination: r.destination,
    depart: r.depart,
    returnDate: r.returnDate,
    adults: r.adults,
    maxStops: maxStops ?? null,
  }));

  const noFlightCacheKeys = new Set<string>();
  const hits = await getDiscoveryPricesBatch(cacheRoutes, { noFlight: noFlightCacheKeys });
  const noFlight = routes
    .filter((r) => noFlightCacheKeys.has(cacheRouteKey({ ...r, maxStops, adults: r.adults })))
    .map((r) => clientRouteKey({ ...r, maxStops }));

  // Build the response keyed by the client's compact routeKey form, converting
  // each cached USD price into the requested display currency at the boundary.
  // null = miss → client falls back to the per-route /api/flights/price endpoint.
  // Deal info (median90d/sampleCount/isDeal/discountPct) is computed here too so
  // the $-value icons + deal border render identically to the per-route path —
  // without it, L2-cache-hit cards lost the median and mis-rendered the tier.
  const entries = await Promise.all(
    routes.map(async (r): Promise<[string, FlightPrice | null]> => {
      const hit = hits.get(cacheRouteKey({ ...r, maxStops, adults: r.adults }));
      const ageMinutes = hit
        ? Math.max(0, Math.round((Date.now() - new Date(hit.fetchedAt).getTime()) / 60_000))
        : null;
      console.log(JSON.stringify({
        event: "deal_candidate",
        searchId,
        spot: r.spot ?? r.destination,
        candidateRank: r.candidateRank ?? null,
        cacheKey: hit?.cacheKey ?? `${r.origin}→${r.destination}→${r.depart.slice(0, 7)}`,
        cacheHit: !!hit,
        cacheAgeMinutes: ageMinutes,
        liveRequestStarted: false,
        liveRequestMs: null,
        liveResult: null,
        dropReason: noFlightCacheKeys.has(cacheRouteKey({ ...r, maxStops, adults: r.adults }))
          ? "no_flight"
          : null,
      }));
      if (!hit) return [clientRouteKey({ ...r, maxStops }), null];
      const usd = hit.price;
      const deal = await resolveRouteTypical(
        r.origin,
        r.destination,
        parseFloat(usd.amount),
        { departDate: r.depart, isRoundTrip: !!r.returnDate },
      );
      const display = await convertFlightPrice(
        { ...usd, median90d: deal.median90d ?? undefined },
        currency,
      );
      const value: FlightPrice = {
        ...display,
        amountUsd: parseFloat(usd.amount),
        median90d: display.median90d ?? null,
        sampleCount: deal.sampleCount,
        // A deal verdict on another week's fare says nothing about these dates.
        isDeal: hit.exactDates ? deal.isDeal : false,
        discountPct: hit.exactDates ? deal.discountPct : 0,
        typicalSource: deal.typicalSource,
        ...(hit.exactDates ? {} : { datesApproximate: true as const }),
      };
      return [clientRouteKey({ ...r, maxStops }), value];
    }),
  );
  const prices: Record<string, FlightPrice | null> = Object.fromEntries(entries);
  console.log(
    `[deals] searchId=${searchId} ${routes.length} candidates → ${routes.length} shown cacheHits=${entries.filter(([, price]) => price != null).length} dropReason=none`,
  );

  return NextResponse.json({ prices, noFlight, source: "discovery-cache", searchId }, {
    headers: { "Cache-Control": "private, max-age=60" },
  });
}
