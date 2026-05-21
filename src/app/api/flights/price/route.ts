// src/app/api/flights/price/route.ts
// GET /api/flights/price
// Query params: origin, destination, depart, return (optional), adults (optional), currency (optional)
// Returns: { amount, currency, deepLinkUrl, cachedAt, stale } on success
// Returns: 400 on invalid params, 429 on rate limit, 503 on API unavailable

import { NextResponse } from "next/server";
import { z } from "zod";
import { checkRateLimit } from "@/lib/flight-rate-limiter";
import { fetchCheapestPrice } from "@/lib/flight-api";
import { getCachedPrice, setCachedPrice } from "@/lib/flight-cache";

// Same format as flight-api.ts. Inlined to keep the helper there private.
function buildPriceRouteSkyscannerUrl(
  origin: string,
  destination: string,
  depart: string,
  returnDate: string | undefined
): string {
  const fmt = (d: string) => d.slice(2).replace(/-/g, "");
  const base = `https://www.skyscanner.net/transport/flights/${origin.toLowerCase()}/${destination.toLowerCase()}/${fmt(depart)}`;
  return returnDate ? `${base}/${fmt(returnDate)}/` : `${base}/`;
}

// Zod validation schema for all query params.
const FlightQuerySchema = z.object({
  origin: z
    .string()
    .regex(/^[A-Z]{2,3}$/, "origin must be a 2-3 letter IATA code"),
  destination: z
    .string()
    .regex(/^[A-Z]{2,3}$/, "destination must be a 2-3 letter IATA code"),
  depart: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "depart must be YYYY-MM-DD"),
  return: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
  adults: z.coerce.number().int().min(1).max(9).default(1),
  currency: z.string().length(3).toUpperCase().default("EUR"),
});

export async function GET(request: Request): Promise<NextResponse> {
  // 1. Extract client IP for rate limiting
  const ip =
    request.headers.get("x-forwarded-for")?.split(",")[0].trim() ??
    request.headers.get("x-real-ip") ??
    "unknown";

  // 2. Validate query params
  const url = new URL(request.url);
  const rawParams = Object.fromEntries(url.searchParams.entries());
  const parsed = FlightQuerySchema.safeParse(rawParams);

  if (!parsed.success) {
    return NextResponse.json(
      {
        error: "invalid_params",
        details: parsed.error.flatten().fieldErrors,
      },
      { status: 400 }
    );
  }

  const {
    origin,
    destination,
    depart,
    return: returnDate,
    adults,
    currency,
  } = parsed.data;

  // 3. Rate limit check — must run before ANY external API call (RATE-02, RATE-03)
  const rateCheck = checkRateLimit(ip);
  if (!rateCheck.allowed) {
    return NextResponse.json(
      { error: "rate_limited", retryAfter: rateCheck.retryAfter },
      {
        status: 429,
        headers: { "Retry-After": String(rateCheck.retryAfter ?? 60) },
      }
    );
  }

  // 4. Fetch price. Order: L1 in-memory (inside fetchCheapestPrice) →
  //    L2 Supabase persistent → Duffel live. The L2 layer survives Vercel
  //    cold starts so /deals shows prices instantly after the first
  //    user-of-day-per-route.
  try {
    const routeKeyInput = {
      origin,
      destination,
      depart,
      returnDate,
    };

    // L2 read-through (skipped naturally if L1 already hit upstream — we
    // can't see L1 from here, so we always try L2; on cold start L1 is empty
    // anyway, and on a warm instance L1 is still cheaper than the next call).
    // Read L2 but ignore stale estimates — those should always come from
    // the live flight-estimates.ts table so edits propagate immediately.
    // Real Duffel prices are still served from L2 (the common case).
    const l2 = await getCachedPrice(routeKeyInput);
    if (l2 && !l2.isEstimate) {
      return NextResponse.json(
        {
          amount: l2.amount,
          currency: l2.currency,
          deepLinkUrl: l2.deepLinkUrl,
          outboundStops: l2.outboundStops,
          outboundDurationMin: l2.outboundDurationMin,
          outboundDepartTime: l2.outboundDepartTime,
          carrier: l2.carrier,
          carrierIata: l2.carrierIata,
          cachedAt: new Date().toISOString(),
          stale: false,
          ...(l2.isEstimate ? { isEstimate: true } : {}),
        },
        { status: 200 }
      );
    }

    const { price, reason, cachedAt, stale } = await fetchCheapestPrice(
      origin,
      destination,
      depart,
      returnDate,
      adults,
      currency
    );

    // L2 write-through. Fire-and-forget — never block the user response on
    // a cache write. Only persist real Duffel prices (mocks and nulls stay
    // L1-only; estimates skip L2 so edits to flight-estimates.ts propagate
    // immediately instead of being trapped in L2 for up to 24h).
    if (price && reason !== "mock" && !price.isEstimate) {
      setCachedPrice(routeKeyInput, price).catch(() => {});
    }

    if (!price) {
      // Even with no price, surface a Skyscanner deep-link so the UI can
      // render "Find flights on Skyscanner →" instead of a dead "—".
      // Don't send a link on api_error (transient; better to hide and retry).
      const fallbackUrl =
        reason === "api_error"
          ? null
          : buildPriceRouteSkyscannerUrl(origin, destination, depart, returnDate);
      return NextResponse.json(
        {
          amount: null,
          currency,
          deepLinkUrl: fallbackUrl,
          cachedAt,
          stale: false,
          reason: reason ?? "no_results",
        },
        { status: 200 }
      );
    }

    // 5. Return successful response — shape matches ROUTE-06
    // reason is included when the price is from mock data (LAUNCH-03 badge trigger)
    return NextResponse.json(
      {
        amount: price.amount,
        currency: price.currency,
        deepLinkUrl: price.deepLinkUrl,
        outboundStops: price.outboundStops,
        outboundDurationMin: price.outboundDurationMin,
        outboundDepartTime: price.outboundDepartTime,
        carrier: price.carrier,
        carrierIata: price.carrierIata,
        cachedAt,
        stale,
        ...(price.isEstimate ? { isEstimate: true } : {}),
        ...(reason === "mock" ? { reason: "mock" } : {}),
      },
      { status: 200 }
    );
  } catch (err) {
    const msg = err instanceof Error ? err.message : "unknown";
    if (msg !== "flight_api_unavailable") {
      console.error(
        `[flights/price] unexpected error: ${msg} origin=${origin} dest=${destination}`
      );
    }
    return NextResponse.json(
      { error: "flight_api_unavailable" },
      { status: 503 }
    );
  }
}
