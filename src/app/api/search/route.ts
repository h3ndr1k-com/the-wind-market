// src/app/api/search/route.ts
// GET /api/search — the narrow-then-price deal engine endpoint.
//   Layer 1: selectCandidates ranks ~410 spots by cached wind × distance and
//            takes the top N. ZERO flight API calls.
//   Layer 2: priceCandidates fetches a REAL current price + typical baseline +
//            deal flag for those N only (cache → Travelpayouts → Duffel).
// Fixed dates only (V1). Emits .tmp/search-trace.json for the crash-test harness.
//
// Rate limits and paid-provider budgets run BEFORE layer 2. Exhausted budgets
// still return ranked results with modeled estimates — they never unbounded
// Duffel/Travelpayouts.

import { NextRequest, NextResponse } from "next/server";
import { promises as fs } from "fs";
import path from "path";
import { z } from "zod";
import { getAllSpots } from "@/lib/spots-db";
import { fetchCachedWindForecasts } from "@/lib/wind-api";
import {
  rankSpotsForWindow,
  selectCandidates,
  isClimatologyKiteable,
  type CandidateSpot,
} from "@/lib/scoring";
import { priceCandidates } from "@/lib/pricing";
import { getOriginRef } from "@/lib/origin-coords";
import { SPORT_CONFIG } from "@/lib/sport-config";
import { clamp } from "@/lib/utils";
import { climatologyRideablePct } from "@/lib/climatology-pct";
import { trustedClientIdentity } from "@/lib/client-identity";
import { consumeRateLimit } from "@/lib/durable-rate-limit";
import {
  SEARCH_GLOBAL_LIMIT,
  SEARCH_GLOBAL_WINDOW_MS,
  SEARCH_MAX_CANDIDATES,
  SEARCH_MAX_N_PARAM,
  SEARCH_MAX_PAID_LOOKUPS,
  SEARCH_PER_CLIENT_LIMIT,
  SEARCH_PER_CLIENT_WINDOW_MS,
  SEARCH_TIME_BUDGET_MS,
  SEARCH_UNTRUSTED_LIMIT,
} from "@/lib/search-limits";

export const dynamic = "force-dynamic";

const Query = z.object({
  origin: z.string().trim().toUpperCase().regex(/^[A-Z]{3}$/, "expected 3-letter IATA"),
  depart: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "expected YYYY-MM-DD"),
  return: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "expected YYYY-MM-DD"),
  sort: z.enum(["value", "wind"]).default("value"),
  n: z.coerce.number().int().min(1).max(SEARCH_MAX_N_PARAM).default(25),
  sport: z.enum(["kite", "wing", "windsurf"]).default("kite"),
  min_wind: z.coerce.number().min(1).max(60).optional(),
});

async function writeTrace(trace: unknown) {
  // Dev/debug only — never write on every anonymous production request.
  if (process.env.SEARCH_TRACE !== "1" && process.env.NODE_ENV === "production") {
    return;
  }
  try {
    const dir = path.join(process.cwd(), ".tmp");
    await fs.mkdir(dir, { recursive: true });
    await fs.writeFile(path.join(dir, "search-trace.json"), JSON.stringify(trace, null, 2));
  } catch {
    // Best-effort only — serverless filesystems are read-only. Never block the
    // response on trace I/O.
  }
}

export async function GET(request: NextRequest) {
  const parsed = Query.safeParse(Object.fromEntries(new URL(request.url).searchParams));
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
  }
  const { origin, depart, return: ret, sort, n, sport, min_wind } = parsed.data;
  if (ret <= depart) {
    return NextResponse.json({ error: "return must be after depart" }, { status: 400 });
  }

  const originRef = getOriginRef(origin);
  if (!originRef) {
    return NextResponse.json({ error: `unknown origin airport ${origin}` }, { status: 400 });
  }

  const identity = trustedClientIdentity(request);
  const perClientLimit = identity.trusted ? SEARCH_PER_CLIENT_LIMIT : SEARCH_UNTRUSTED_LIMIT;
  const paidConfigured = Boolean(
    process.env.DUFFEL_ACCESS_TOKEN || process.env.TRAVELPAYOUTS_TOKEN,
  );

  const perClient = await consumeRateLimit(
    `search:${identity.key}`,
    perClientLimit,
    SEARCH_PER_CLIENT_WINDOW_MS,
  );
  if (!perClient.allowed) {
    return NextResponse.json(
      { error: "rate_limited" },
      {
        status: 429,
        headers: { "Retry-After": String(perClient.retryAfterSec) },
      },
    );
  }

  const global = await consumeRateLimit(
    "search:global",
    SEARCH_GLOBAL_LIMIT,
    SEARCH_GLOBAL_WINDOW_MS,
  );
  // Paid providers need the shared (durable) limiter. Until migration 018 is
  // applied, skip live Duffel/Travelpayouts rather than spending unbounded.
  const durableReady =
    !paidConfigured ||
    (perClient.backend === "durable" && global.backend === "durable");
  const allowProviders = global.allowed && durableReady;

  const t0 = Date.now();
  const minWind = min_wind ?? SPORT_CONFIG[sport].minKts;
  const spots = await getAllSpots();
  const forecasts = await fetchCachedWindForecasts(spots);
  const departMonthIdx = new Date(`${depart}T12:00:00Z`).getUTCMonth();

  // Layer 1 — wind signal per spot (cached forecast preferred, climatology
  // fallback). No flight calls here.
  const ranked = rankSpotsForWindow(
    spots,
    forecasts,
    new Date(`${depart}T12:00:00Z`),
    new Date(`${ret}T12:00:00Z`),
    { lat: originRef.lat, lon: originRef.lon },
    minWind,
    sport,
  );
  const rankedById = new Map(ranked.map((r) => [r.spot.id, r]));

  const inputs: CandidateSpot[] = spots.map((spot) => {
    const r = rankedById.get(spot.id);
    if (r && (r.totalDays ?? 0) > 0) {
      return {
        spot,
        kiteableDaysPct: r.kiteableDaysPct ?? 0,
        rideableDays: r.kiteableDays ?? 0,
        avgWindKts: r.avgWindSpeedKts ?? 0,
      };
    }
    // No live forecast coverage — fall back to climatology for the depart month.
    if (isClimatologyKiteable(spot, departMonthIdx)) {
      const hours = spot.kiteableHoursByMonth?.[departMonthIdx] ?? 0;
      return {
        spot,
        kiteableDaysPct: clamp(climatologyRideablePct(hours), 0, 100),
        rideableDays: hours > 0 ? 1 : 0,
        avgWindKts: spot.meanWindKtsByMonth?.[departMonthIdx] ?? minWind,
      };
    }
    return { spot, kiteableDaysPct: 0, rideableDays: 0, avgWindKts: 0 };
  });

  const priceN = Math.min(n, SEARCH_MAX_CANDIDATES);
  const candidates = selectCandidates(inputs, originRef, { sortMode: sort, n: priceN });
  const tSelect = Date.now();

  const results = await priceCandidates(candidates, originRef, depart, ret, {
    allowProviders,
    allowLive: allowProviders,
    timeBudgetMs: SEARCH_TIME_BUDGET_MS,
    maxPaidLookups: allowProviders ? SEARCH_MAX_PAID_LOOKUPS : 0,
  });
  const tPrice = Date.now();

  await writeTrace({
    generatedAt: new Date().toISOString(),
    origin,
    sortMode: sort,
    dates: { depart, return: ret },
    counts: { spots: spots.length, candidates: candidates.length, results: results.length },
    timingMs: { selection: tSelect - t0, pricing: tPrice - tSelect, total: tPrice - t0 },
    flightCallsDuringSelection: 0, // selectCandidates is pure — structurally zero
    budgets: {
      allowProviders,
      identityTrusted: identity.trusted,
      perClientBackend: perClient.backend,
      globalBackend: global.backend,
    },
    sample: candidates.slice(0, 5).map((c) => ({
      spotId: c.spot.id,
      dest: c.spot.nearestAirport,
      kiteableDaysPct: c.kiteableDaysPct,
      estTravelHours: Math.round(c.estTravelHours * 10) / 10, // internal — trace only
    })),
  });

  return NextResponse.json({
    origin,
    sortMode: sort,
    dates: { depart, return: ret },
    count: results.length,
    results, // PricedResult[] — real prices + deal flags, no distance fields
    budgets: {
      allowProviders,
      pricedCandidates: candidates.length,
    },
  });
}
