// src/app/api/flights/deal-prices/route.ts
// POST — price a set of known destination airports from one origin for fixed
// dates, via the deal engine (cache → Travelpayouts → Duffel getLiveOffer).
// Returns a real current price + typical baseline + deal flag per dest. This is
// the STABLE, split-fallback-free path the Trending row and spot page consume
// (distinct from /api/search, which RANKS candidates).
//
// Returns: 400 invalid body, 429 rate-limited, 200 with { prices }.

import { NextResponse } from "next/server";
import { z } from "zod";
import { checkRateLimit } from "@/lib/flight-rate-limiter";
import { priceRoutes, type RoutePrice } from "@/lib/pricing";

export const dynamic = "force-dynamic";

// Must stay under useDealPrices' SETTLE_DEADLINE_MS (12s), or a cold batch
// resolves after the client has already given up and revealed an empty set.
const PRICE_BUDGET_MS = 9000;

const Body = z.object({
  origin: z.string().trim().toUpperCase().regex(/^[A-Z]{3}$/, "expected 3-letter IATA"),
  depart: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "expected YYYY-MM-DD"),
  return: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "expected YYYY-MM-DD").optional(),
  dests: z
    .array(z.string().trim().toUpperCase().regex(/^[A-Z]{3}$/))
    .min(1)
    .max(40),
  cacheDays: z.number().int().min(1).max(7).optional(),
});

export async function POST(request: Request): Promise<NextResponse> {
  const ip =
    request.headers.get("x-forwarded-for")?.split(",")[0].trim() ??
    request.headers.get("x-real-ip") ??
    "unknown";

  let json: unknown;
  try {
    json = await request.json();
  } catch {
    return NextResponse.json({ error: "invalid_json" }, { status: 400 });
  }
  const parsed = Body.safeParse(json);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "invalid_params", details: parsed.error.flatten().fieldErrors },
      { status: 400 },
    );
  }

  // Rate limit before any external call. Only cache-miss dests reach Duffel,
  // but guard anyway so a hostile caller can't fan out the live legs.
  const rate = checkRateLimit(ip);
  if (!rate.allowed) {
    return NextResponse.json(
      { error: "rate_limited", retryAfter: rate.retryAfter },
      { status: 429, headers: { "Retry-After": String(rate.retryAfter ?? 60) } },
    );
  }

  const { origin, depart, return: ret, dests, cacheDays } = parsed.data;
  const priced = await priceRoutes(origin, dests, depart, ret, {
    currentPriceMaxAgeMs: cacheDays ? cacheDays * 24 * 60 * 60 * 1000 : undefined,
    timeBudgetMs: PRICE_BUDGET_MS,
  });

  const prices: Record<string, RoutePrice> = {};
  for (const [dest, p] of priced) prices[dest] = p;

  return NextResponse.json(
    { origin, depart, return: ret ?? null, prices },
    // Per-user short edge cache; the underlying flight_prices cache enforces TTL.
    { headers: { "Cache-Control": "private, max-age=60" } },
  );
}
