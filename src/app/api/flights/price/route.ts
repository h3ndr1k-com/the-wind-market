// src/app/api/flights/price/route.ts
// GET /api/flights/price
// Query params: origin, destination, depart, return (optional), adults (optional), currency (optional)
// Returns: { amount, currency, deepLinkUrl, cachedAt, stale } on success
// Returns: 400 on invalid params, 429 on rate limit, 503 on API unavailable

import { NextResponse } from "next/server";
import { z } from "zod";
import { checkRateLimit } from "@/lib/flight-rate-limiter";
import { fetchCheapestPrice } from "@/lib/flight-api";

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

  // 4. Fetch price (cache-first, then Kiwi on miss, or mock if no key)
  try {
    const { price, reason, cachedAt, stale } = await fetchCheapestPrice(
      origin,
      destination,
      depart,
      returnDate,
      adults,
      currency
    );

    if (!price) {
      return NextResponse.json(
        {
          amount: null,
          currency,
          deepLinkUrl: null,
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
