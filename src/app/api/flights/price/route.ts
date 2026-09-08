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
import { dealInfoFor } from "@/lib/flight-price-history";
import { estimateRouteFareUsd } from "@/lib/price-estimate";
import {
  getCurrentCached,
  getMonthWindows,
  TRAVELPAYOUTS_CONFIGURED,
} from "@/lib/travelpayouts";
import type { FlightPrice } from "@/types";
import { agentDebugLogServer } from "@/lib/agent-debug-log.server";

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
  // fast=1: cold-cascade lookup with a tight retry budget. It split-checks a
  // missing or implausibly high sparse round-trip quote before returning it.
  // Set by useFlightPricesBatch's per-route fallback.
  fast: z.enum(["0", "1"]).optional(),
  // retry=1: the client's single post-settle retry pass. Bypasses the L1
  // `rate_limited` negative-cache entry so the retry actually reaches Duffel.
  retry: z.enum(["0", "1"]).optional(),
  // live=1 is reserved for a user's commitment click and the bounded
  // background refresh. It bypasses both persistent and in-memory caches.
  live: z.enum(["0", "1"]).optional(),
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
  const fast = parsed.data.fast === "1";
  const bypassRateLimitedCache = parsed.data.retry === "1";
  const forceLive = parsed.data.live === "1";

  // 3. Rate limit check — must run before ANY external API call (RATE-02, RATE-03)
  const rateCheck = checkRateLimit(ip);
  if (!rateCheck.allowed) {
    // #region agent log
    agentDebugLogServer({
      hypothesisId: "H1",
      location: "api/flights/price/route.ts:ip-rate",
      message: "IP rate_limited before fetch",
      data: {
        origin: parsed.data.origin,
        destination: parsed.data.destination,
        depart: parsed.data.depart,
        fast: parsed.data.fast === "1",
        retryAfter: rateCheck.retryAfter ?? null,
      },
    });
    // #endregion
    return NextResponse.json(
      { error: "rate_limited", reason: "rate_limited", retryAfter: rateCheck.retryAfter },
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
    const l2 = forceLive ? null : await getCachedPrice(routeKeyInput);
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
          amountUsd: parseFloat(l2.amount),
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

    // Travelpayouts cached fares before live Duffel — especially helpful for
    // far-month /deals searches where L2 is cold but TP's corpus has a price.
    if (!forceLive && TRAVELPAYOUTS_CONFIGURED) {
      let tpDepart = depart;
      let tpReturn = returnDate;
      let tp = await getCurrentCached(origin, destination, depart, returnDate);
      if (!tp && returnDate) {
        const tripLenDays = Math.round(
          (new Date(`${returnDate}T12:00:00Z`).getTime() -
            new Date(`${depart}T12:00:00Z`).getTime()) /
            86_400_000,
        );
        const monthWindows = await getMonthWindows(
          origin,
          destination,
          depart.slice(0, 7),
          tripLenDays,
          maxStops ?? null,
        );
        const window = monthWindows?.[0];
        if (window) {
          tpDepart = window.departDate;
          tpReturn = window.returnDate;
          tp = {
            value: window.value,
            currency: window.currency,
            numConnections: window.numConnections,
            ticketLink: window.ticketLink,
          };
        }
      }
      if (tp) {
        const usdPrice: FlightPrice = {
          amount: tp.value.toFixed(2),
          amountUsd: tp.value,
          currency: "USD",
          isRoundTrip: !!returnDate,
          deepLinkUrl:
            tp.ticketLink ||
            buildSkyscannerUrl(origin, destination, tpDepart, tpReturn, maxStops === 0),
          flightOfferId: "",
          lastTicketingDate: null,
          outboundStops: tp.numConnections,
          returnStops: tp.numConnections,
        };
        setCachedPrice(
          {
            origin,
            destination,
            depart: tpDepart,
            returnDate: tpReturn,
            maxStops: maxStops ?? null,
          },
          usdPrice,
        ).catch(() => {});
        const deal = await dealInfoFor(origin, destination, tp.value);
        const display = await convertFlightPrice(
          { ...usdPrice, median90d: deal.median90d ?? undefined },
          currency,
        );
        return NextResponse.json(
          {
            amount: display.amount,
            currency: display.currency,
            amountUsd: tp.value,
            deepLinkUrl: display.deepLinkUrl,
            outboundStops: display.outboundStops,
            returnStops: display.returnStops,
            outboundDurationMin: display.outboundDurationMin,
            carrier: display.carrier,
            carrierIata: display.carrierIata,
            flightOfferId: usdPrice.flightOfferId,
            lastTicketingDate: usdPrice.lastTicketingDate,
            cachedAt: new Date().toISOString(),
            stale: false,
            median90d: display.median90d ?? null,
            sampleCount: deal.sampleCount,
            isDeal: deal.isDeal,
            discountPct: deal.discountPct,
          },
          { status: 200 },
        );
      }
    }

    const { price, reason, cachedAt, stale } = await fetchCheapestPrice(
      origin,
      destination,
      depart,
      returnDate,
      adults,
      "USD", // fetch canonical USD; convert to the display `currency` below
      maxStops ?? null,
      { fast, bypassRateLimitedCache, forceLive },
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
      // #region agent log
      agentDebugLogServer({
        hypothesisId: "H1",
        location: "api/flights/price/route.ts:null-price",
        message: "price amount null",
        data: {
          origin,
          destination,
          depart,
          returnDate: returnDate ?? null,
          fast,
          reason: reason ?? "no_results",
        },
      });
      // #endregion
      return NextResponse.json(
        {
          amount: null,
          currency,
          deepLinkUrl: fallbackUrl,
          cachedAt,
          stale: false,
          reason: reason ?? "no_results",
          // Modeled fallback fare (USD) so the card can render "≈ $X" next to
          // the Skyscanner CTA instead of a blank. Null only when coords are
          // unknown. Never a bookable quote; skip on transient api_error so a
          // Duffel hiccup doesn't demote a real route to an estimate display.
          estimateUsd:
            reason === "api_error"
              ? null
              : estimateRouteFareUsd(origin, destination, { oneWay: !returnDate }),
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
    // #region agent log
    agentDebugLogServer({
      hypothesisId: "H1",
      location: "api/flights/price/route.ts:ok",
      message: "price ok",
      data: {
        origin,
        destination,
        depart,
        fast,
        reason: reason ?? "live",
        amount: display.amount,
      },
    });
    // #endregion
    return NextResponse.json(
      {
        amount: display.amount,
        currency: display.currency,
        amountUsd: parseFloat(price.amount),
        deepLinkUrl: display.deepLinkUrl,
        outboundStops: display.outboundStops,
        returnStops: display.returnStops,
        stopsExceedFilter: display.stopsExceedFilter,
        outboundDurationMin: display.outboundDurationMin,
        returnDurationMin: display.returnDurationMin,
        outboundDepartTime: display.outboundDepartTime,
        outboundArrivalTime: display.outboundArrivalTime,
        returnDepartTime: display.returnDepartTime,
        returnArrivalTime: display.returnArrivalTime,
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
    // #region agent log
    agentDebugLogServer({
      hypothesisId: "H1",
      location: "api/flights/price/route.ts:catch",
      message: "price route threw",
      data: { origin, destination, depart, fast, err: msg },
    });
    // #endregion
    if (msg !== "flight_api_unavailable") {
      console.error(
        `[flights/price] unexpected error: ${msg} origin=${origin} dest=${destination}`
      );
    }
    return NextResponse.json(
      { error: "flight_api_unavailable", reason: "api_error" },
      { status: 503 }
    );
  }
}
