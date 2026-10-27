// src/app/api/flights/price/route.ts
// GET /api/flights/price
// Query params: origin, destination, depart, return (optional), adults (optional), currency (optional)
// Returns: { amount, currency, deepLinkUrl, cachedAt, stale } on success
// Returns: 400 on invalid params, 429 on rate limit, 503 on API unavailable

import { NextResponse } from "next/server";
import { z } from "zod";
import { guardProviderRequest } from "@/lib/provider-budget";
import { fetchCheapestPrice, buildSkyscannerUrl } from "@/lib/flight-api";
import { getCachedPrice, setCachedPrice } from "@/lib/flight-cache";
import { convertFlightPrice } from "@/lib/fx-rates";
import { resolveRouteTypical } from "@/lib/route-typical";
import { estimateRouteFareUsd } from "@/lib/price-estimate";
import { TRAVELPAYOUTS_CONFIGURED } from "@/lib/travelpayouts";
import {
  findLiveDegradedQuote,
  findTravelpayoutsQuote,
} from "@/lib/flight-live-degrade";
import type { FlightPrice } from "@/types";

/** Build the standard success body from a canonical-USD FlightPrice (L2 / live). */
async function priceSuccessBody(
  price: FlightPrice,
  origin: string,
  destination: string,
  depart: string,
  returnDate: string | undefined,
  currency: string,
  extras: {
    cachedAt: string;
    stale: boolean;
    reason?: string;
    liveDegraded?: boolean;
    maxStops?: number | null;
  },
) {
  const parsedAmount = parseFloat(price.amount);
  const deal = await resolveRouteTypical(origin, destination, parsedAmount, {
    departDate: depart,
    isRoundTrip: !!returnDate,
  });
  if (extras.reason === "mock") {
    deal.isDeal = false;
  }
  const display = await convertFlightPrice(
    { ...price, median90d: deal.median90d ?? undefined },
    currency,
  );
  // Always rebuild the booking link at serve time so L1/L2 rows cached under
  // an older Skyscanner domain (.net) still open the origin's market site.
  const deepLinkUrl = buildSkyscannerUrl(
    origin,
    destination,
    depart,
    returnDate,
    extras.maxStops === 0,
  );
  return {
    amount: display.amount,
    currency: display.currency,
    amountUsd: Number.isFinite(parsedAmount) ? parsedAmount : undefined,
    deepLinkUrl,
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
    flightOfferId: price.flightOfferId,
    lastTicketingDate: price.lastTicketingDate,
    isSplit: price.isSplit,
    cachedAt: extras.cachedAt,
    stale: extras.stale,
    median90d: display.median90d ?? null,
    sampleCount: deal.sampleCount,
    isDeal: deal.isDeal,
    discountPct: deal.discountPct,
    typicalSource: deal.typicalSource,
    ...(extras.reason === "mock" ? { reason: "mock" as const } : {}),
    ...(extras.liveDegraded ? { liveDegraded: true as const } : {}),
  };
}

async function liveDegradedResponse(
  routeKeyInput: {
    origin: string;
    destination: string;
    depart: string;
    returnDate?: string;
    adults?: number;
    maxStops: number | null;
  },
  currency: string,
): Promise<NextResponse | null> {
  const hit = await findLiveDegradedQuote(routeKeyInput);
  if (!hit) return null;
  return NextResponse.json(
    await priceSuccessBody(
      hit.price,
      routeKeyInput.origin,
      routeKeyInput.destination,
      routeKeyInput.depart,
      routeKeyInput.returnDate,
      currency,
      {
        cachedAt: hit.cachedAt,
        stale: true,
        liveDegraded: true,
        maxStops: routeKeyInput.maxStops,
      },
    ),
    { status: 200 },
  );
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
  // Validate query params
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

  // Serve warm L2 cache BEFORE the paid-provider budget gate. Cached Duffel
  // quotes are not an outbound spend; gating them (#144) left deals cards on
  // "est." forever whenever the durable limiter was unavailable.
  try {
    // Canonical cache key — no currency segment (rows are USD; convert below).
    // maxStops only carves a separate row for the nonstop tier (see routeKey).
    const routeKeyInput = {
      origin,
      destination,
      depart,
      returnDate,
      adults,
      maxStops: maxStops ?? null,
    };

    // L2 read-through (skipped on live=1 so commitment surfaces re-quote).
    // Discovery serves cache before the paid-provider budget gate — cached
    // quotes are not outbound spend; gating them (#144) left deals cards on
    // "est." forever whenever the durable limiter was unavailable.
    if (!forceLive) {
      const l2 = await getCachedPrice(routeKeyInput);
      if (l2) {
        return NextResponse.json(
          await priceSuccessBody(l2, origin, destination, depart, returnDate, currency, {
            cachedAt: l2.priceCheckedAt ?? new Date().toISOString(),
            stale: false,
            maxStops: maxStops ?? null,
          }),
          { status: 200 },
        );
      }
    }

    // Rate limit / durable budget — only before Travelpayouts or Duffel spend.
    const budgetError = await guardProviderRequest(request, "flights");
    if (budgetError) {
      // Check flight / spot-detail use live=1 and skip L2 above. When the
      // durable spend gate is closed (Supabase RPC down or client quota),
      // degrade to the same quote the deals card already showed rather
      // than hard-failing with provider_budget_unavailable.
      if (forceLive) {
        const degraded = await liveDegradedResponse(routeKeyInput, currency);
        if (degraded) return degraded;
      }
      return budgetError;
    }

    // Travelpayouts cached fares before live Duffel — especially helpful for
    // far-month /deals searches where L2 is cold but TP's corpus has a price.
    // live=1 skips this so commitment surfaces try Duffel first; on Duffel
    // empty they fall through to findLiveDegradedQuote below.
    if (!forceLive && TRAVELPAYOUTS_CONFIGURED) {
      const tp = await findTravelpayoutsQuote(
        origin,
        destination,
        depart,
        returnDate,
        maxStops ?? null,
      );
      if (tp) {
        setCachedPrice(
          {
            origin,
            destination,
            depart: tp.depart,
            returnDate: tp.returnDate,
            maxStops: maxStops ?? null,
          },
          tp.price,
        ).catch(() => {});
        const deal = await resolveRouteTypical(origin, destination, parseFloat(tp.price.amount), {
          departDate: tp.depart,
          isRoundTrip: !!returnDate,
        });
        const display = await convertFlightPrice(
          { ...tp.price, median90d: deal.median90d ?? undefined },
          currency,
        );
        return NextResponse.json(
          {
            amount: display.amount,
            currency: display.currency,
            amountUsd: tp.price.amountUsd ?? parseFloat(tp.price.amount),
            deepLinkUrl: buildSkyscannerUrl(
              origin,
              destination,
              tp.depart,
              tp.returnDate,
              maxStops === 0,
            ),
            outboundStops: display.outboundStops,
            returnStops: display.returnStops,
            outboundDurationMin: display.outboundDurationMin,
            carrier: display.carrier,
            carrierIata: display.carrierIata,
            flightOfferId: tp.price.flightOfferId,
            lastTicketingDate: tp.price.lastTicketingDate,
            cachedAt: new Date().toISOString(),
            stale: false,
            median90d: display.median90d ?? null,
            sampleCount: deal.sampleCount,
            isDeal: deal.isDeal,
            discountPct: deal.discountPct,
            typicalSource: deal.typicalSource,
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
      // Check flight showed a card fare but Duffel has nothing for these exact
      // dates (thin GIB→Caribbean routes, seasonal gaps). Serve the deals-card
      // source (L2 / discovery / Travelpayouts) with liveDegraded rather than
      // "No flights found" when we already displayed a price upstream.
      if (forceLive) {
        const degraded = await liveDegradedResponse(routeKeyInput, currency);
        if (degraded) return degraded;
      }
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
    return NextResponse.json(
      await priceSuccessBody(price, origin, destination, depart, returnDate, currency, {
        cachedAt,
        stale,
        reason,
        maxStops: maxStops ?? null,
      }),
      { status: 200 },
    );
  } catch (err) {
    const msg = err instanceof Error ? err.message : "unknown";
    if (msg !== "flight_api_unavailable") {
      console.error(
        `[flights/price] unexpected error: ${msg} origin=${origin} dest=${destination}`
      );
    }
    // Live commitment path: Duffel/budget threw after the gate. Prefer the
    // same quote the deals card showed over a hard Skyscanner-only fail.
    if (forceLive) {
      try {
        const degraded = await liveDegradedResponse(
          {
            origin,
            destination,
            depart,
            returnDate,
            adults,
            maxStops: maxStops ?? null,
          },
          currency,
        );
        if (degraded) return degraded;
      } catch {
        // fall through to 503
      }
    }
    return NextResponse.json(
      { error: "flight_api_unavailable", reason: "api_error" },
      { status: 503 }
    );
  }
}
