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
import {
  getCurrentCached,
  getMonthWindows,
  TRAVELPAYOUTS_CONFIGURED,
} from "@/lib/travelpayouts";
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
  return {
    amount: display.amount,
    currency: display.currency,
    amountUsd: Number.isFinite(parsedAmount) ? parsedAmount : undefined,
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
      // degrade to the same L2 quote the deals card already showed rather
      // than hard-failing with provider_budget_unavailable.
      if (forceLive) {
        const cached = await getCachedPrice(routeKeyInput);
        if (cached) {
          return NextResponse.json(
            await priceSuccessBody(
              cached,
              origin,
              destination,
              depart,
              returnDate,
              currency,
              {
                cachedAt: cached.priceCheckedAt ?? new Date().toISOString(),
                stale: true,
                liveDegraded: true,
              },
            ),
            { status: 200 },
          );
        }
      }
      return budgetError;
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
        const deal = await resolveRouteTypical(origin, destination, tp.value, {
          departDate: tpDepart,
          isRoundTrip: !!returnDate,
        });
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
    // same L2 quote the deals card showed over a hard Skyscanner-only fail.
    if (forceLive) {
      try {
        const cached = await getCachedPrice({
          origin,
          destination,
          depart,
          returnDate,
          adults,
          maxStops: maxStops ?? null,
        });
        if (cached) {
          return NextResponse.json(
            await priceSuccessBody(
              cached,
              origin,
              destination,
              depart,
              returnDate,
              currency,
              {
                cachedAt: cached.priceCheckedAt ?? new Date().toISOString(),
                stale: true,
                liveDegraded: true,
              },
            ),
            { status: 200 },
          );
        }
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
