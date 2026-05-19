// src/app/api/cron/warm-prices/route.ts
// Vercel Cron endpoint: pre-warm the L2 (Supabase) flight-price cache nightly
// so testers see instant prices on /deals the moment they land.
//
// Auth: same shape as /api/alerts/check —
//   - `Authorization: Bearer ${CRON_SECRET}` (manual + Vercel when secret set), OR
//   - `x-vercel-cron: 1` (Vercel auto-adds this when no secret is configured).
//
// Route selection (per the Phase 2.x cache-warm spec):
//   origins      = distinct profiles.home_airport ?? beta_signups.home_airport,
//                  capped at 10; fallback to a 6-origin hardcoded list.
//   destinations = top 30 spots by climatology rank for current + next month,
//                  deduplicated; resolved to their nearestAirport IATA.
//   windows      = X: depart=today+7,  return=today+14  (always)
//                  Z: depart=first Sat of each spot's peak climatology month,
//                     return=+7 days   (only when peak month ≠ today's month)
//   total        ≈ origins × destinations × ~1.5 windows. Hard cap = 200.
//
// Be polite to Duffel: 200ms delay between requests. With 200 routes × 200ms
// that's ~40s of pacing, comfortably inside the 60s Vercel function timeout.

import { NextRequest, NextResponse } from "next/server";
import { KITE_SPOTS } from "@/lib/spots-data";
import { rankSpotsByClimatology } from "@/lib/scoring";
import { fetchCheapestPrice } from "@/lib/flight-api";
import { setCachedPrice, type RouteKey } from "@/lib/flight-cache";
import { createServiceClient } from "@/lib/supabase/server";
import type { KiteSpot } from "@/types";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const FALLBACK_ORIGINS = ["JFK", "AMS", "LHR", "CDG", "MIA", "YUL"];
const MAX_ORIGINS = 10;
const TOP_SPOTS_PER_MONTH = 30;
const HARD_ROUTE_CAP = 200;
const REQUEST_DELAY_MS = 200;

function authorized(request: NextRequest): boolean {
  const secret = process.env.CRON_SECRET;
  const header = request.headers.get("authorization") ?? "";
  if (secret) return header === `Bearer ${secret}`;
  return request.headers.get("x-vercel-cron") === "1";
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function formatYmd(d: Date): string {
  return d.toISOString().slice(0, 10);
}

function addDays(d: Date, days: number): Date {
  const out = new Date(d);
  out.setUTCDate(out.getUTCDate() + days);
  return out;
}

// First Saturday of the given calendar month (UTC). Used by the Z window so
// peak-season trips line up to a natural Sat→Sat week.
function firstSaturdayOfMonth(year: number, monthIndex: number): Date {
  const d = new Date(Date.UTC(year, monthIndex, 1));
  // 0 = Sun, 6 = Sat — walk forward until Sat.
  const dow = d.getUTCDay();
  const offset = (6 - dow + 7) % 7;
  d.setUTCDate(1 + offset);
  return d;
}

// Identify the spot's peak month from climatology arrays. Prefers
// kiteableHoursPerDayByMonth (more discriminating signal) and falls back to
// meanWindKtsByMonth. Returns null when neither field is present, in which
// case the Z window is skipped for that spot.
function peakMonthForSpot(spot: KiteSpot): number | null {
  const series =
    (spot.kiteableHoursPerDayByMonth && spot.kiteableHoursPerDayByMonth.length === 12
      ? spot.kiteableHoursPerDayByMonth
      : null) ??
    (spot.meanWindKtsByMonth && spot.meanWindKtsByMonth.length === 12
      ? spot.meanWindKtsByMonth
      : null);
  if (!series) return null;
  let bestIdx = 0;
  let bestVal = -Infinity;
  for (let i = 0; i < 12; i++) {
    if (series[i] > bestVal) {
      bestVal = series[i];
      bestIdx = i;
    }
  }
  if (bestVal <= 0) return null;
  return bestIdx + 1; // 1-12
}

// Returns 1 or 2 (depart, return) pairs for a given spot.
//   - X (always): today+7 / today+14
//   - Z (when peak month ≠ current month): first-Saturday-of-peak-month / +7
function tripWindowsForSpot(
  spot: KiteSpot,
  today: Date,
): Array<{ depart: string; returnDate: string }> {
  const windows: Array<{ depart: string; returnDate: string }> = [];

  // X — default short-horizon window.
  windows.push({
    depart: formatYmd(addDays(today, 7)),
    returnDate: formatYmd(addDays(today, 14)),
  });

  // Z — peak-season window.
  const peak = peakMonthForSpot(spot);
  const currentMonth = today.getUTCMonth() + 1;
  if (peak && peak !== currentMonth) {
    // Pick the next future occurrence of the peak month (this year or next).
    let year = today.getUTCFullYear();
    if (peak <= currentMonth) year += 1;
    const depart = firstSaturdayOfMonth(year, peak - 1);
    const ret = addDays(depart, 7);
    windows.push({
      depart: formatYmd(depart),
      returnDate: formatYmd(ret),
    });
  }

  return windows;
}

// Pulls distinct home airports from the profiles table if it exists, then
// from beta_signups (which is what we actually have in beta). Falls back to
// the hardcoded list when neither yields any results. Capped at MAX_ORIGINS.
async function resolveOrigins(): Promise<string[]> {
  try {
    const supabase = createServiceClient();
    const seen = new Set<string>();

    // Try `profiles` first (future schema).
    try {
      const { data: profileData } = await supabase
        .from("profiles")
        .select("home_airport")
        .not("home_airport", "is", null);
      for (const row of profileData ?? []) {
        const iata = (row as { home_airport?: string }).home_airport;
        if (iata && typeof iata === "string") {
          seen.add(iata.toUpperCase().trim());
        }
      }
    } catch {
      // profiles table doesn't exist yet — fall through to beta_signups.
    }

    // Always also check beta_signups (Phase 2 reality).
    const { data: betaData } = await supabase
      .from("beta_signups")
      .select("home_airport")
      .not("home_airport", "is", null);
    for (const row of betaData ?? []) {
      const iata = (row as { home_airport?: string }).home_airport;
      if (iata && typeof iata === "string") {
        seen.add(iata.toUpperCase().trim());
      }
    }

    if (seen.size === 0) return FALLBACK_ORIGINS.slice(0, MAX_ORIGINS);
    return Array.from(seen).slice(0, MAX_ORIGINS);
  } catch (err) {
    console.warn(
      `[warm-prices] origin_resolve_failed msg=${err instanceof Error ? err.message : "unknown"} — using fallback origins`,
    );
    return FALLBACK_ORIGINS.slice(0, MAX_ORIGINS);
  }
}

// Combines top-N spots by climatology for current + next month, dedups by
// nearestAirport, drops spots without a nearestAirport.
function resolveDestinations(today: Date): KiteSpot[] {
  const currentMonth = today.getUTCMonth() + 1;
  const nextMonth = currentMonth === 12 ? 1 : currentMonth + 1;
  const currentRanked = rankSpotsByClimatology(KITE_SPOTS, currentMonth, "kite").slice(
    0,
    TOP_SPOTS_PER_MONTH,
  );
  const nextRanked = rankSpotsByClimatology(KITE_SPOTS, nextMonth, "kite").slice(
    0,
    TOP_SPOTS_PER_MONTH,
  );
  const seenAirports = new Set<string>();
  const result: KiteSpot[] = [];
  for (const spot of [...currentRanked, ...nextRanked]) {
    const iata = spot.nearestAirport?.toUpperCase().trim();
    if (!iata) continue;
    if (seenAirports.has(iata)) continue;
    seenAirports.add(iata);
    result.push(spot);
  }
  return result;
}

interface RoutePlan {
  origin: string;
  destination: string;
  depart: string;
  returnDate: string;
}

function buildRoutePlan(
  origins: string[],
  destinations: KiteSpot[],
  today: Date,
): RoutePlan[] {
  const plan: RoutePlan[] = [];
  for (const origin of origins) {
    for (const spot of destinations) {
      const destAirport = spot.nearestAirport.toUpperCase().trim();
      if (destAirport === origin) continue; // skip same-airport pairs
      const windows = tripWindowsForSpot(spot, today);
      for (const w of windows) {
        plan.push({
          origin,
          destination: destAirport,
          depart: w.depart,
          returnDate: w.returnDate,
        });
      }
    }
  }
  return plan;
}

async function handle(request: NextRequest): Promise<NextResponse> {
  if (!authorized(request)) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  const startedAt = Date.now();
  const url = new URL(request.url);
  const limitParam = url.searchParams.get("limit");
  const userLimit = limitParam ? Math.max(0, parseInt(limitParam, 10) || 0) : null;
  const effectiveLimit = userLimit ? Math.min(userLimit, HARD_ROUTE_CAP) : HARD_ROUTE_CAP;

  const today = new Date();
  const origins = await resolveOrigins();
  const destinations = resolveDestinations(today);
  const fullPlan = buildRoutePlan(origins, destinations, today);
  const plan = fullPlan.slice(0, effectiveLimit);

  let succeeded = 0;
  let failed = 0;

  for (let i = 0; i < plan.length; i++) {
    const route = plan[i];
    try {
      const result = await fetchCheapestPrice(
        route.origin,
        route.destination,
        route.depart,
        route.returnDate,
        1,
        "USD",
      );
      if (result.price) {
        const key: RouteKey = {
          origin: route.origin,
          destination: route.destination,
          depart: route.depart,
          returnDate: route.returnDate,
        };
        await setCachedPrice(key, result.price);
        succeeded += 1;
      } else {
        // Empty result (no_results, no_source, api_error) — counts as failed
        // for the summary so we can see how many routes Duffel didn't price.
        failed += 1;
      }
    } catch (err) {
      failed += 1;
      console.warn(
        `[warm-prices] route_failed origin=${route.origin} dest=${route.destination} depart=${route.depart} msg=${err instanceof Error ? err.message : "unknown"}`,
      );
    }
    // Polite delay between calls — skip after the last one.
    if (i < plan.length - 1) await sleep(REQUEST_DELAY_MS);
  }

  return NextResponse.json({
    attempted: plan.length,
    succeeded,
    failed,
    durationMs: Date.now() - startedAt,
    plannedTotal: fullPlan.length,
    origins: origins.length,
    destinations: destinations.length,
    // First few routes that ran — handy for verifying the planner in dev.
    samples: plan.slice(0, 5),
  });
}

export async function GET(request: NextRequest): Promise<NextResponse> {
  return handle(request);
}

export async function POST(request: NextRequest): Promise<NextResponse> {
  return handle(request);
}
