// src/app/api/flights/price/route.ts
// GET /api/flights/price
// Query params: origin, destination, depart, return (optional), adults (optional), currency (optional)
// Returns: { amount, currency, deepLinkUrl, cachedAt, stale } on success
// Returns: 400 on invalid params, 429 on rate limit, 503 on API unavailable

import { NextResponse } from "next/server";
import { z } from "zod";
import { checkRateLimit } from "@/lib/flight-rate-limiter";
import { fetchCheapestPrice, buildSkyscannerUrl } from "@/lib/flight-api";
import { getCachedPrice, setCachedPrice } from "@/lib/flight-cache";
import { convertFlightPrice } from "@/lib/fx-rates";
import {
  getRollingMedian,
  isDeal as isDealFn,
  MIN_SAMPLES_FOR_DEAL,
} from "@/lib/flight-price-history";

// Server-side rolling-median lookup. Returns the deal-detection trio
// (median90d, sampleCount, isDeal, discountPct) for the route, or all
// zeros/false when the table has insufficient data. Never throws — a
// median lookup failure should not 503 the price endpoint.
async function dealInfoFor(
  origin: string,
  destination: string,
  amount: number,
): Promise<{
  median90d: number | null;
  sampleCount: number;
  isDeal: boolean;
  discountPct: number;
}> {
  try {
    const { median, sampleCount } = await getRollingMedian(origin, destination, 90);
    const flagged = isDealFn(amount, median, sampleCount);
    // Only emit a discount once the route has enough history to trust its
    // median. Below the floor the median is a 1–2-point guess, so a "discount"
    // is noise — the deals-page sorts treat discountPct > 0 as the single
    // "below typical" signal, so a noisy value would resurface the exact
    // absolute-price ranking this change removes. Clamped to >= 0 so a price
    // at/above typical reads as 0 (not a deal) and sinks in Best Deal.
    const hasTrustedMedian =
      median != null && median > 0 && sampleCount >= MIN_SAMPLES_FOR_DEAL;
    const discountPct =
      hasTrustedMedian && amount > 0
        ? Math.max(0, Math.round(((median - amount) / median) * 100))
        : 0;
    return { median90d: median, sampleCount, isDeal: flagged, discountPct };
  } catch {
    return { median90d: null, sampleCount: 0, isDeal: false, discountPct: 0 };
  }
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
  // User's Max Stops preference: 0=nonstop, 1, 2, or absent=any (server caps
  // any/null at ≤1 stop as the anti-junk default — see fetchCheapestPrice).
  max_stops: z.coerce.number().int().min(0).max(2).optional(),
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
    max_stops: maxStops,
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
    // Canonical cache key — no currency segment (rows are USD; convert below).
    // maxStops only carves a separate row for the nonstop tier (see routeKey).
    const routeKeyInput = {
      origin,
      destination,
      depart,
      returnDate,
      maxStops: maxStops ?? null,
    };

    // L2 read-through (skipped naturally if L1 already hit upstream — we
    // can't see L1 from here, so we always try L2; on cold start L1 is empty
    // anyway, and on a warm instance L1 is still cheaper than the next call).
    const l2 = await getCachedPrice(routeKeyInput);
    if (l2) {
      // l2 is canonical USD. Deal detection runs in USD (amount vs USD median);
      // convertFlightPrice then converts amount + median90d together into the
      // requested display currency (or leaves both USD on an FX miss).
      const deal = await dealInfoFor(origin, destination, parseFloat(l2.amount));
      const display = await convertFlightPrice(
        { ...l2, median90d: deal.median90d ?? undefined },
        currency,
      );
      return NextResponse.json(
        {
          amount: display.amount,
          currency: display.currency,
          deepLinkUrl: display.deepLinkUrl,
          outboundStops: display.outboundStops,
          returnStops: display.returnStops,
          stopsExceedFilter: display.stopsExceedFilter,
          outboundDurationMin: display.outboundDurationMin,
          outboundDepartTime: display.outboundDepartTime,
          carrier: display.carrier,
          carrierIata: display.carrierIata,
          // Phase 3 booking handle. From the L2 cache, so the Duffel offer may
          // already be expired (rows live up to 48h; offers expire far sooner) —
          // lastTicketingDate carries the offer's expiry so the consumer can
          // tell a still-bookable id from a stale one and re-quote when needed.
          flightOfferId: l2.flightOfferId,
          lastTicketingDate: l2.lastTicketingDate,
          isSplit: l2.isSplit,
          cachedAt: new Date().toISOString(),
          stale: false,
          median90d: display.median90d ?? null,
          sampleCount: deal.sampleCount,
          isDeal: deal.isDeal,
          discountPct: deal.discountPct,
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
      "USD", // fetch canonical USD; convert to the display `currency` below
      maxStops ?? null,
    );

    // L2 write-through. Fire-and-forget — never block the user response on a
    // cache write. Stores the canonical USD payload (mocks and nulls stay L1-only).
    if (price && reason !== "mock") {
      setCachedPrice(routeKeyInput, price).catch(() => {});
    }

    if (!price) {
      // Even with no price, surface a Skyscanner deep-link so the UI can
      // render "Find flights on Skyscanner →" instead of a dead "—".
      // Don't send a link on api_error (transient; better to hide and retry).
      // reason may be: "no_results" | "too_far_out" | "no_source" | "api_error"
      // All except api_error get a Skyscanner deep-link so the UI shows
      // "Find flights on Skyscanner →" instead of a dead "—".
      const fallbackUrl =
        reason === "api_error"
          ? null
          : buildSkyscannerUrl(origin, destination, depart, returnDate, maxStops === 0);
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
    // Mock prices skip the deal lookup (median computed over real fetches only).
    const deal =
      reason === "mock"
        ? { median90d: null, sampleCount: 0, isDeal: false, discountPct: 0 }
        : await dealInfoFor(origin, destination, parseFloat(price.amount));
    // price is canonical USD; convert amount + median90d into the display currency.
    const display = await convertFlightPrice(
      { ...price, median90d: deal.median90d ?? undefined },
      currency,
    );
    return NextResponse.json(
      {
        amount: display.amount,
        currency: display.currency,
        deepLinkUrl: display.deepLinkUrl,
        outboundStops: display.outboundStops,
        returnStops: display.returnStops,
        stopsExceedFilter: display.stopsExceedFilter,
        outboundDurationMin: display.outboundDurationMin,
        outboundDepartTime: display.outboundDepartTime,
        carrier: display.carrier,
        carrierIata: display.carrierIata,
        // Phase 3 booking handle. Live fetch — id is fresh; lastTicketingDate is
        // the offer's expiry. For a split round-trip the id is the outbound leg
        // only, so isSplit signals booking must re-quote both legs.
        flightOfferId: price.flightOfferId,
        lastTicketingDate: price.lastTicketingDate,
        isSplit: price.isSplit,
        cachedAt,
        stale,
        median90d: display.median90d ?? null,
        sampleCount: deal.sampleCount,
        isDeal: deal.isDeal,
        discountPct: deal.discountPct,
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
