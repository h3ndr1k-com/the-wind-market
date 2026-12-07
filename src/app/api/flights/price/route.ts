// src/app/api/flights/price/route.ts
// GET /api/flights/price
// Query params: origin, destination, depart, return (optional), adults (optional), currency (optional)
// Returns: { amount, currency, deepLinkUrl, cachedAt, stale } on success
// Returns: 400 on invalid params, 429 on rate limit, 503 on API unavailable

import { NextResponse } from "next/server";
import { z } from "zod";
import { guardProviderRequest } from "@/lib/provider-budget";
import { buildSkyscannerUrl, noResultsCacheTtlMs } from "@/lib/flight-api";
import { getCachedEntry, setCachedPrice, setCachedPriceMiss } from "@/lib/flight-cache";
import { convertFlightPrice } from "@/lib/fx-rates";
import { resolveRouteTypical } from "@/lib/route-typical";
import { estimateRouteFareUsd } from "@/lib/price-estimate";
import {
  findLiveDegradedQuote,
  findTravelpayoutsQuote,
} from "@/lib/flight-live-degrade";
import { isFreshLiveQuote, isYoungerThan } from "@/lib/live-quote-reuse";
import { quoteCheapestFare } from "@/lib/fare-quote";
import { isCurrentFareBasis } from "@/lib/fare-selection";
import { findCheaperElsewhereHint } from "@/lib/elsewhere-fare";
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
    /** Fare is for other dates in the month, not the dates requested. */
    datesApproximate?: boolean;
    maxStops?: number | null;
    /** Headline already came from Travelpayouts — skip "seen cheaper elsewhere". */
    fromTravelpayouts?: boolean;
    /**
     * Opt-in: compare Travelpayouts for a "seen from $X on other sites" hint.
     * Kept off for plain L2 cache hits so /deals refresh doesn't fan out TP.
     * Set on live Duffel quotes and Check-flight degrade paths.
     */
    includeElsewhereHint?: boolean;
    typical?: Awaited<ReturnType<typeof resolveRouteTypical>>;
  },
) {
  const parsedAmount = parseFloat(price.amount);
  const deal = extras.typical ?? await resolveRouteTypical(origin, destination, parsedAmount, {
    departDate: depart,
    isRoundTrip: !!returnDate,
  });
  if (extras.reason === "mock") {
    deal.isDeal = false;
  }
  // A deal verdict on another week's fare says nothing about these dates.
  if (extras.datesApproximate) {
    deal.isDeal = false;
    deal.discountPct = 0;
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
  const elsewhereFrom =
    extras.includeElsewhereHint &&
    extras.reason !== "mock" &&
    Number.isFinite(parsedAmount)
      ? await findCheaperElsewhereHint({
          origin,
          destination,
          depart,
          returnDate,
          headlineAmountUsd: parsedAmount,
          currency,
          headlineFromTravelpayouts: extras.fromTravelpayouts === true,
        })
      : null;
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
    fareSource: price.fareSource,
    fareCorroborated: price.fareCorroborated,
    cachedAt: extras.cachedAt,
    stale: extras.stale,
    median90d: display.median90d ?? null,
    sampleCount: deal.sampleCount,
    isDeal: deal.isDeal,
    discountPct: deal.discountPct,
    typicalSource: deal.typicalSource,
    ...(extras.reason === "mock" ? { reason: "mock" as const } : {}),
    ...(extras.liveDegraded ? { liveDegraded: true as const } : {}),
    ...(extras.datesApproximate ? { datesApproximate: true as const } : {}),
    ...(elsewhereFrom ? { elsewhereFrom } : {}),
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
        datesApproximate: hit.datesApproximate,
        maxStops: routeKeyInput.maxStops,
        fromTravelpayouts: hit.source === "travelpayouts",
        includeElsewhereHint: hit.source !== "travelpayouts",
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
  // User's Max Stops preference: 0=nonstop, 1, 2, or absent=any (cheapest
  // fare across every stop count; see quoteCheapestFare).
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
  // max_age_min=N: the deals refresh's freshness bound. A cached fare older
  // than N minutes is re-quoted (normal budget, not live=1) so the card shows
  // roughly what Check flight will; if the re-quote fails, the older fare is
  // still served rather than nothing.
  max_age_min: z.coerce.number().int().min(15).max(2880).optional(),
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
  const maxAgeMs =
    parsed.data.max_age_min != null ? parsed.data.max_age_min * 60_000 : null;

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

    // L2 read-through. Only rows written by quoteCheapestFare are reused;
    // legacy rows (Duffel-only, at most two connections, sometimes two
    // one-ways summed) are re-quoted. live=1 additionally requires the row to
    // be younger than ~15 min so a second Check flight click is instant.
    const l2Entry = await getCachedEntry(routeKeyInput);
    const l2 = l2Entry?.kind === "price" ? l2Entry.price : null;
    const l2Current = l2 && isCurrentFareBasis(l2) ? l2 : null;
    // Older than the caller's max age: re-quote, but keep it as the fallback.
    const l2TooOld =
      !forceLive && l2Current != null && maxAgeMs != null && !isYoungerThan(l2Current.priceCheckedAt, maxAgeMs);
    const staleFallback = l2TooOld ? l2Current : null;
    const serveStaleFallback = async () =>
      staleFallback
        ? NextResponse.json(
            await priceSuccessBody(staleFallback, origin, destination, depart, returnDate, currency, {
              cachedAt: staleFallback.priceCheckedAt ?? new Date().toISOString(),
              stale: true,
              maxStops: maxStops ?? null,
            }),
            { status: 200 },
          )
        : null;
    if (!forceLive) {
      if (l2Current && !l2TooOld) {
        return NextResponse.json(
          await priceSuccessBody(l2Current, origin, destination, depart, returnDate, currency, {
            cachedAt: l2Current.priceCheckedAt ?? new Date().toISOString(),
            stale: false,
            maxStops: maxStops ?? null,
          }),
          { status: 200 },
        );
      }
      // A fresh "no flight" / "unreliable" marker answers the card without
      // another provider spend. Check flight (live=1) always re-quotes.
      if (
        l2Entry?.kind === "miss" &&
        (l2Entry.reason === "no_results" || l2Entry.reason === "unreliable_quote")
      ) {
        return NextResponse.json(
          {
            amount: null,
            currency,
            deepLinkUrl: buildSkyscannerUrl(origin, destination, depart, returnDate, maxStops === 0),
            cachedAt: new Date().toISOString(),
            stale: false,
            reason: l2Entry.reason,
            estimateUsd:
              l2Entry.reason === "unreliable_quote"
                ? (l2Entry.estimateUsd ??
                  estimateRouteFareUsd(origin, destination, { oneWay: !returnDate }))
                : null,
          },
          { status: 200 },
        );
      }
    } else {
      const l2Fresh = l2Current;
      if (l2Fresh && isFreshLiveQuote(l2Fresh.priceCheckedAt)) {
        return NextResponse.json(
          await priceSuccessBody(
            l2Fresh,
            origin,
            destination,
            depart,
            returnDate,
            currency,
            {
              cachedAt: l2Fresh.priceCheckedAt ?? new Date().toISOString(),
              stale: false,
              maxStops: maxStops ?? null,
            },
          ),
          { status: 200 },
        );
      }
    }

    // Rate limit / durable budget — only before Travelpayouts or Duffel spend.
    const budgetError = await guardProviderRequest(request, "flights", {
      live: forceLive,
    });
    if (budgetError) {
      // Check flight / spot-detail use live=1. When the durable spend gate is
      // closed, degrade to the same quote the deals card already showed rather
      // than hard-failing with provider_budget_unavailable.
      if (forceLive) {
        const degraded = await liveDegradedResponse(routeKeyInput, currency);
        if (degraded) return degraded;
      }
      const fallback = await serveStaleFallback();
      if (fallback) return fallback;
      return budgetError;
    }

    // One quote path for the deals card and Check flight: cheapest fare
    // across Duffel and Travelpayouts (any stop count), same dates, same
    // party, canonical USD, with the outlier guard applied.
    const quote = await quoteCheapestFare(
      {
        origin,
        destination,
        depart,
        returnDate,
        adults,
        maxStops: maxStops ?? null,
      },
      // A too-old row must not be answered from the in-memory L1 copy of the
      // same old quote, so the re-quote skips L1 like live=1 does.
      { fast, bypassRateLimitedCache, forceLive: forceLive || l2TooOld },
    );
    const { price, reason, cachedAt, stale } = quote;

    // L2 write-through. Fire-and-forget; stores the canonical USD payload
    // (mocks stay L1-only).
    if (price && reason !== "mock") {
      setCachedPrice(routeKeyInput, price).catch(() => {});
    }

    if (!price) {
      console.log(
        JSON.stringify({
          event: "flight_price_empty",
          reason: reason ?? "no_results",
          route: `${origin}-${destination}`,
          depart,
          returnDate: returnDate ?? null,
          maxStops: maxStops ?? null,
          fast,
          forceLive,
        }),
      );
      const deepLinkUrl = buildSkyscannerUrl(
        origin,
        destination,
        depart,
        returnDate,
        maxStops === 0,
      );
      // No provider has a bookable fare for these dates. Record it so the
      // deals list can hide the destination, and answer the card and Check
      // flight the same way.
      if (reason === "no_results") {
        setCachedPriceMiss(
          routeKeyInput,
          "no_results",
          noResultsCacheTtlMs(depart),
        ).catch(() => {});
        return NextResponse.json(
          {
            amount: null,
            currency,
            deepLinkUrl,
            cachedAt,
            stale: false,
            reason: "no_results",
            estimateUsd: null,
          },
          { status: 200 },
        );
      }
      // The only fare found was an uncorroborated outlier (for example two
      // one-way tickets summed on a long-haul route). Neither surface shows
      // it as a price; both fall back to the labelled estimate.
      if (reason === "unreliable_quote") {
        setCachedPriceMiss(
          routeKeyInput,
          "unreliable_quote",
          noResultsCacheTtlMs(depart),
          { estimateUsd: quote.estimateUsd ?? null },
        ).catch(() => {});
        return NextResponse.json(
          {
            amount: null,
            currency,
            deepLinkUrl,
            cachedAt,
            stale: false,
            reason: "unreliable_quote",
            estimateUsd: quote.estimateUsd ?? null,
          },
          { status: 200 },
        );
      }
      // Transient or unconfigured provider: Check flight shows the fare the
      // deals card already showed rather than a hard empty state.
      if (forceLive) {
        const degraded = await liveDegradedResponse(routeKeyInput, currency);
        if (degraded) return degraded;
      }
      const fallback = await serveStaleFallback();
      if (fallback) return fallback;
      // reason may be "too_far_out" | "no_source" | "api_error" |
      // "rate_limited". All except api_error get a Skyscanner deep-link.
      const fallbackUrl = reason === "api_error" ? null : deepLinkUrl;
      let estimateUsd: number | null = null;
      if (reason !== "api_error") {
        const monthFare = await findTravelpayoutsQuote(
          origin,
          destination,
          depart,
          returnDate,
          maxStops ?? null,
        );
        if (monthFare?.price) {
          const amt =
            monthFare.price.amountUsd ?? parseFloat(monthFare.price.amount);
          if (Number.isFinite(amt) && amt > 0) estimateUsd = Math.round(amt);
        }
        if (estimateUsd == null) {
          estimateUsd = estimateRouteFareUsd(origin, destination, {
            oneWay: !returnDate,
          });
        }
      }
      return NextResponse.json(
        {
          amount: null,
          currency,
          deepLinkUrl: fallbackUrl,
          cachedAt,
          stale: false,
          reason: reason ?? "no_results",
          // Modeled / month-cache fallback fare (USD) so the card can render
          // "≈ $X" next to the Skyscanner CTA instead of a blank. Null only
          // when coords are unknown or on transient api_error.
          estimateUsd,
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
        typical: quote.typical,
        // Duffel (and live) headlines: check TP for a cheaper-elsewhere hint.
        includeElsewhereHint: reason !== "mock" && forceLive,
        fromTravelpayouts: price.fareSource === "travelpayouts",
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
