// src/app/api/destinations/route.ts
// GET /api/destinations — ranked + paginated destination list. Server-side
// ranking over the full destination pool (Phase 03.5 SSR-01/02). Wind data
// flows from the in-memory cache in wind-api.ts (filled by the warm-prices
// + warm-wind crons); flight prices flow from the L2 supabase cache filled
// by the warm-prices cron. Both caches respond fast on cache hit; misses
// either fetch synchronously (wind — small per-request fan-out) or return
// null (flight — never block the request, the cron eventually fills it).

import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { buildDestinations, representativeAirport } from "@/lib/destinations";
import {
  rankDestinations,
  calculateWindValueScore,
  kiteableHoursPct,
  DEAL_GAIN,
  DEAL_DISCOUNT_CAP,
} from "@/lib/scoring";
import { fetchAllWindForecasts } from "@/lib/wind-api";
import { getCachedPrice } from "@/lib/flight-cache";
import {
  getRollingMedian,
  isDeal as priceIsDeal,
  MIN_SAMPLES_FOR_DEAL,
} from "@/lib/flight-price-history";

export const dynamic = "force-dynamic";

const SortSchema = z.enum(["wind-value", "wind-only", "best-price"]).default("wind-value");
const SportSchema = z.enum(["kite", "wing", "windsurf"]).default("kite");

const Query = z.object({
  origin: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z]{3}$/, "expected 3-letter IATA")
    .optional(),
  from: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "expected YYYY-MM-DD")
    .optional(),
  to: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "expected YYYY-MM-DD")
    .optional(),
  sport: SportSchema,
  sort: SortSchema,
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(50).default(20),
  minWind: z.coerce.number().int().min(0).max(50).default(12),
});

interface DestinationRanked {
  id: string;
  name: string;
  country: string;
  primaryAirport: string;
  spotCount: number;
  hasTransfer: boolean;
  bestSpotId: string;
  avgWindKts: number;
  peakWindKts: number;
  kiteableDaysPct: number;
  dominantDirectionDeg: number;
  flightPriceAmount: number | null;
  flightPriceCurrency: string | null;
  windValueStars: number;
  constituentSpotIds: string[];
  isDeal: boolean;
  median90d: number | null;
  median90dSampleCount: number;
}

function isoToday(): string {
  return new Date().toISOString().slice(0, 10);
}

function addDays(isoDate: string, days: number): string {
  const d = new Date(isoDate + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export async function GET(request: NextRequest): Promise<NextResponse> {
  const url = new URL(request.url);
  const parsed = Query.safeParse(Object.fromEntries(url.searchParams.entries()));
  if (!parsed.success) {
    return NextResponse.json(
      { error: "invalid_params", details: parsed.error.flatten().fieldErrors },
      { status: 400 },
    );
  }
  const q = parsed.data;
  const fromIso = q.from ?? addDays(isoToday(), 7);
  const toIso = q.to ?? addDays(fromIso, 7);
  const fromDate = new Date(fromIso + "T00:00:00Z");
  const toDate = new Date(toIso + "T23:59:59Z");

  const destinations = buildDestinations();
  const allSpots = destinations.flatMap((d) => d.spots);
  let forecasts: Awaited<ReturnType<typeof fetchAllWindForecasts>>;
  try {
    forecasts = await fetchAllWindForecasts(allSpots);
  } catch (err) {
    console.warn(`[api/destinations] wind_fetch_failed msg=${err instanceof Error ? err.message : "unknown"}`);
    return NextResponse.json({ error: "wind_unavailable" }, { status: 503 });
  }

  const rankedDestinations = rankDestinations(
    destinations,
    forecasts,
    fromDate,
    toDate,
    null, // server has no userLocation — distance decay is no-op
    q.minWind,
    q.sport,
  );

  // Hydrate flight prices + rolling medians in parallel. On cache miss the
  // price is null (cron fills it); without a price we don't compute a median
  // (no use case — isDeal needs an amount to compare).
  const enrichmentLookups = q.origin
    ? await Promise.all(
        rankedDestinations.map(async (rd) => {
          const dest = representativeAirport(rd.destination);
          const [cached, median] = await Promise.all([
            getCachedPrice({
              origin: q.origin!,
              destination: dest,
              depart: fromIso,
              returnDate: toIso,
              // Match the warm-prices cron — it stores in USD. The /deals page
              // (which fetches per-user-currency via /api/flights/price) bypasses
              // this endpoint entirely.
              currency: "USD",
            }),
            getRollingMedian(q.origin!, dest, 90),
          ]);
          return { cached, median };
        }),
      )
    : rankedDestinations.map(() => ({
        cached: null,
        median: { median: null, sampleCount: 0 },
      }));

  // Map rankedDestinations + price/median lookups → DestinationRanked rows.
  const enriched: DestinationRanked[] = rankedDestinations.map((rd, i) => {
    const { cached: price, median } = enrichmentLookups[i];
    const priceAmount = price ? parseFloat(price.amount) : null;
    const ridePct =
      rd.best.forecast.length > 0
        ? kiteableHoursPct(rd.best.forecast, q.minWind)
        : (rd.best.kiteableDaysPct ?? 0);
    const wvs = calculateWindValueScore({
      avgWindKts: rd.best.avgWindSpeedKts,
      rideableHoursPct: ridePct,
      estimatedFlightCost: priceAmount ?? null,
      kiteableDaysPct: rd.best.kiteableDaysPct,
    });
    const dealFlag =
      priceAmount != null
        ? priceIsDeal(priceAmount, median.median, median.sampleCount)
        : false;
    return {
      id: rd.destination.id,
      name: rd.best.spot.name,
      country: rd.destination.country,
      primaryAirport: representativeAirport(rd.destination),
      spotCount: rd.spotCount,
      hasTransfer: rd.hasTransfer,
      bestSpotId: rd.best.spot.id,
      avgWindKts: rd.best.avgWindSpeedKts,
      peakWindKts: rd.best.peakWindSpeedKts,
      kiteableDaysPct: rd.best.kiteableDaysPct ?? 0,
      dominantDirectionDeg: rd.best.dominantDirection,
      flightPriceAmount: priceAmount,
      flightPriceCurrency: price?.currency ?? null,
      windValueStars: wvs.stars,
      constituentSpotIds: rd.spots.map((r) => r.spot.id),
      isDeal: dealFlag,
      median90d: median.median,
      median90dSampleCount: median.sampleCount,
    };
  });

  // Apply sort mode. wind-value re-sorts by windValueStars × a continuous
  // deal multiplier (mirrors the /deals flex path): the further a route is
  // below its 90-day typical price, the bigger the boost, capped so a freak
  // outlier doesn't bury genuinely windy spots. The wire payload keeps the
  // unboosted windValueStars; the DestinationCard recomputes its own
  // deal-aware star client-side (calculateWindDealScore) for display. Gated
  // on sample count so a
  // 1–2-point median doesn't fabricate discounts. Boost is internal — the
  // wire payload keeps the raw windValueStars so the client shows an honest
  // rating.
  const dealMultOf = (r: DestinationRanked): number => {
    if (
      r.flightPriceAmount == null ||
      r.median90d == null ||
      r.median90d <= 0 ||
      r.median90dSampleCount < MIN_SAMPLES_FOR_DEAL
    ) {
      return 1;
    }
    const discount = Math.max(
      0,
      Math.min(DEAL_DISCOUNT_CAP, (r.median90d - r.flightPriceAmount) / r.median90d),
    );
    return 1 + DEAL_GAIN * discount;
  };
  let sorted = enriched;
  if (q.sort === "wind-value") {
    sorted = [...enriched].sort((a, b) => {
      const aBoosted = a.windValueStars * dealMultOf(a);
      const bBoosted = b.windValueStars * dealMultOf(b);
      if (aBoosted !== bBoosted) return bBoosted - aBoosted;
      return b.kiteableDaysPct - a.kiteableDaysPct;
    });
  } else if (q.sort === "wind-only") {
    sorted = [...enriched].sort((a, b) => b.kiteableDaysPct - a.kiteableDaysPct);
  } else if (q.sort === "best-price") {
    sorted = [...enriched].sort((a, b) => {
      const pa = a.flightPriceAmount ?? Number.POSITIVE_INFINITY;
      const pb = b.flightPriceAmount ?? Number.POSITIVE_INFINITY;
      if (pa === pb) return b.kiteableDaysPct - a.kiteableDaysPct;
      return pa - pb;
    });
  }

  const totalCount = sorted.length;
  const offset = (q.page - 1) * q.pageSize;
  const page = sorted.slice(offset, offset + q.pageSize);

  return NextResponse.json(
    {
      destinations: page,
      totalCount,
      page: q.page,
      pageSize: q.pageSize,
    },
    {
      headers: {
        // Edge cache: 10 min fresh, 30 min stale-while-revalidate. Wind
        // moves on hour timescale; this is a comfortable buffer.
        "Cache-Control": "s-maxage=600, stale-while-revalidate=1800",
      },
    },
  );
}
