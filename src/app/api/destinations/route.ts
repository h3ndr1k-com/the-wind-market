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
import { commercialHubFor } from "@/lib/airport-hubs";
import {
  rankDestinations,
  calculateWindValueScore,
  kiteableHoursPct,
} from "@/lib/scoring";
import { fetchAllWindForecasts } from "@/lib/wind-api";
import { getCachedPrice } from "@/lib/flight-cache";
import {
  getRollingMedian,
  isDeal as priceIsDeal,
  MIN_SAMPLES_FOR_DEAL,
} from "@/lib/flight-price-history";
import { rideableHoursPer100 } from "@/lib/deal-sort";
import { estimateRouteFareUsd } from "@/lib/price-estimate";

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
  sortPriceAmount: number | null;
  priceKind: "cached" | "estimate" | "unavailable";
  valueHoursPer100: number | null;
  rank: number;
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

  const rankedAll = rankDestinations(
    destinations,
    forecasts,
    fromDate,
    toDate,
    null, // server has no userLocation — distance decay is no-op
    q.minWind,
    q.sport,
  );

  // You can't fly from a place to itself. Drop any destination whose priced
  // airport is the origin (e.g. origin=MRS surfacing the Marseille destination).
  // Compare hub-mapped origin too, so origin=HFA also drops the Haifa
  // destination (whose representative airport is now TLV via the hub map).
  const originHub = q.origin ? commercialHubFor(q.origin) : null;
  const rankedDestinations = originHub
    ? rankedAll.filter((rd) => representativeAirport(rd.destination) !== originHub)
    : rankedAll;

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
        ? kiteableHoursPct(rd.best.forecast, q.minWind, rd.best.spot.id)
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
    const trustedEstimate =
      median.median != null && median.sampleCount >= MIN_SAMPLES_FOR_DEAL
        ? median.median
        : null;
    // Guaranteed floor: no cached quote and no trusted median → modeled fare,
    // so price-aware sorts still rank the row instead of sinking it to -∞.
    const modelEstimate =
      priceAmount == null && trustedEstimate == null && q.origin
        ? estimateRouteFareUsd(q.origin, representativeAirport(rd.destination))
        : null;
    const sortPriceAmount = priceAmount ?? trustedEstimate ?? modelEstimate;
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
      sortPriceAmount,
      priceKind: priceAmount != null ? "cached" : sortPriceAmount != null ? "estimate" : "unavailable",
      valueHoursPer100: rideableHoursPer100({
        ridePct,
        tripDays: Math.max(1, Math.round((toDate.getTime() - fromDate.getTime()) / 86_400_000)),
        price: sortPriceAmount,
      }),
      rank: 0,
    };
  });

  // Apply the same literal metrics the client labels expose. A trusted route
  // median is an estimate when no fresh cached quote exists; callers can
  // distinguish it via priceKind and replace it with a live card quote.
  let sorted = enriched;
  if (q.sort === "wind-value") {
    sorted = [...enriched].sort((a, b) => {
      const av = a.valueHoursPer100 ?? Number.NEGATIVE_INFINITY;
      const bv = b.valueHoursPer100 ?? Number.NEGATIVE_INFINITY;
      if (av !== bv) return bv - av;
      if (a.kiteableDaysPct !== b.kiteableDaysPct) return b.kiteableDaysPct - a.kiteableDaysPct;
      const ap = a.sortPriceAmount ?? Number.POSITIVE_INFINITY;
      const bp = b.sortPriceAmount ?? Number.POSITIVE_INFINITY;
      if (ap !== bp) return ap - bp;
      return a.name.localeCompare(b.name);
    });
  } else if (q.sort === "wind-only") {
    sorted = [...enriched].sort((a, b) => b.kiteableDaysPct - a.kiteableDaysPct);
  } else if (q.sort === "best-price") {
    sorted = [...enriched].sort((a, b) => {
      const pa = a.sortPriceAmount ?? Number.POSITIVE_INFINITY;
      const pb = b.sortPriceAmount ?? Number.POSITIVE_INFINITY;
      if (pa === pb) {
        if (a.kiteableDaysPct !== b.kiteableDaysPct) return b.kiteableDaysPct - a.kiteableDaysPct;
        return a.name.localeCompare(b.name);
      }
      return pa - pb;
    });
  }

  sorted = sorted.map((row, index) => ({ ...row, rank: index + 1 }));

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
