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
import { setCachedPrice, type RouteKey, routeKey } from "@/lib/flight-cache";
import { createServiceClient } from "@/lib/supabase/server";
import { buildDestinations, representativeAirport } from "@/lib/destinations";
import type { KiteSpot } from "@/types";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const FALLBACK_ORIGINS = ["JFK", "AMS", "LHR", "CDG", "MIA", "YUL"];
const MAX_ORIGINS = 10;
const TOP_SPOTS_PER_MONTH = 30;
const HARD_ROUTE_CAP = 200;
const REQUEST_DELAY_MS = 200;
// Match the horizon cap in flight-api.ts — don't burn Duffel quota on dates
// past airline inventory loading.
const MAX_ADVANCE_DAYS = 180;
// Phase 03.6 HIST-05: expand warm coverage from top-30 destinations to all
// destinations × all beta-signup origins. Cap per-run at WARM_CACHE_ROUTE_CAP
// (default 500). When the cap binds, rotate by least-recently-warmed so
// coverage is eventually complete across runs.
const WARM_CACHE_ROUTE_CAP: number = (() => {
  const env = parseInt(process.env.WARM_CACHE_ROUTE_CAP ?? "", 10);
  if (Number.isFinite(env) && env > 0) return env;
  return 500;
})();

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

// Every Saturday inside (year, monthIndex), on or after `today`, within the
// flight horizon. Mirrors scoring.ts `saturdayWindowsInMonth` so the leaderboard
// reads (which pick the cheapest of these weeks) hit the warmed L2 entries
// instead of cascading to live Duffel. Returns first-Saturday first.
function saturdaysOfMonth(year: number, monthIndex: number, today: Date): Date[] {
  const out: Date[] = [];
  const d = firstSaturdayOfMonth(year, monthIndex);
  while (d.getUTCMonth() === monthIndex) {
    const daysOut = (d.getTime() - today.getTime()) / 86_400_000;
    if (d >= today && daysOut <= MAX_ADVANCE_DAYS) out.push(new Date(d));
    d.setUTCDate(d.getUTCDate() + 7);
  }
  return out;
}

// Identify the spot's peak month from climatology arrays. Prefers
// kiteableHoursByMonth (5-yr scrape, more discriminating signal) and falls back
// to meanWindKtsByMonth. Returns null when neither field is present, in which
// case the Z window is skipped for that spot.
function peakMonthForSpot(spot: KiteSpot): number | null {
  const series =
    (spot.kiteableHoursByMonth && spot.kiteableHoursByMonth.length === 12
      ? spot.kiteableHoursByMonth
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
//   - X (always): today+30 / today+37
//   - Z (when peak month ≠ current month): first-Saturday-of-peak-month / +7
//
// X window matches the /deals page's FLEX default (FLEX_DEFAULT_DEPART_DAYS=30,
// FLEX_DEFAULT_TRIP_LEN=7 in DealsClient.tsx). If this mismatches the page
// default, every user visit hits cold L2 → 30 fresh Duffel calls → rate-limit
// cascade → every card renders "Find on Skyscanner" fallback. Keep aligned.
function tripWindowsForSpot(
  spot: KiteSpot,
  today: Date,
): Array<{ depart: string; returnDate: string }> {
  const windows: Array<{ depart: string; returnDate: string }> = [];

  // X — default-page-window. MUST match FLEX_DEFAULT_DEPART_DAYS +
  // FLEX_DEFAULT_TRIP_LEN in DealsClient.tsx.
  windows.push({
    depart: formatYmd(addDays(today, 30)),
    returnDate: formatYmd(addDays(today, 37)),
  });

  // Z — peak-season windows. Warm EVERY Saturday of the peak month (not just
  // the first) so the /deals flex grid, which now prices all of them and shows
  // the cheapest/best-ROI week, reads warm L2 for whichever week it picks.
  const peak = peakMonthForSpot(spot);
  const currentMonth = today.getUTCMonth() + 1;
  if (peak && peak !== currentMonth) {
    // Pick the next future occurrence of the peak month (this year or next).
    let year = today.getUTCFullYear();
    if (peak <= currentMonth) year += 1;
    for (const depart of saturdaysOfMonth(year, peak - 1, today)) {
      windows.push({
        depart: formatYmd(depart),
        returnDate: formatYmd(addDays(depart, 7)),
      });
    }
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

// Phase 03.6 HIST-05: returns every destination's representative airport
// across the full clustered destination pool (~250-300 IATAs). Replaces
// the top-30 climatology-ranked slice when ?expanded=1 is set on the
// warm-prices request.
function resolveAllDestinationAirports(): string[] {
  const seen = new Set<string>();
  for (const dest of buildDestinations()) {
    const iata = representativeAirport(dest)?.toUpperCase().trim();
    if (!iata) continue;
    seen.add(iata);
  }
  return Array.from(seen);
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

// Matches HomeClient's TOP_N_LIVE — the homepage prices exactly this many
// climatology-ranked spots.
const TOP_HOMEPAGE_SPOTS = 20;

// The homepage (HomeClient) prices its top-20 climatology spots for the DEPART
// month (today+30) over the X window only. Warm exactly those, across every
// origin, FIRST — so when HARD_ROUTE_CAP binds it's the homepage routes that
// claim the budget and all origins' homepages hit warm cache, instead of the
// first ~3 origins eating the cap on broader /deals routes.
function resolveHomepageDestinations(today: Date): KiteSpot[] {
  const departMonth = addDays(today, 30).getUTCMonth() + 1;
  const ranked = rankSpotsByClimatology(KITE_SPOTS, departMonth, "kite").slice(
    0,
    TOP_HOMEPAGE_SPOTS,
  );
  const seen = new Set<string>();
  const out: KiteSpot[] = [];
  for (const spot of ranked) {
    const iata = spot.nearestAirport?.toUpperCase().trim();
    if (!iata || seen.has(iata)) continue;
    seen.add(iata);
    out.push(spot);
  }
  return out;
}

function buildHomepagePlan(
  origins: string[],
  dests: KiteSpot[],
  today: Date,
): RoutePlan[] {
  const depart = formatYmd(addDays(today, 30));
  const returnDate = formatYmd(addDays(today, 37));
  const plan: RoutePlan[] = [];
  for (const origin of origins) {
    for (const spot of dests) {
      const destAirport = spot.nearestAirport.toUpperCase().trim();
      if (destAirport === origin) continue;
      plan.push({ origin, destination: destAirport, depart, returnDate });
    }
  }
  return plan;
}

function dedupePlan(routes: RoutePlan[]): RoutePlan[] {
  const seen = new Set<string>();
  const out: RoutePlan[] = [];
  for (const r of routes) {
    const k = `${r.origin}|${r.destination}|${r.depart}|${r.returnDate}`;
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(r);
  }
  return out;
}

// Phase 03.6 HIST-05: read recency of every candidate route from the L2
// flight_price_cache and return them sorted least-recently-warmed first.
// Routes with no cache entry sort first (epoch=0). When WARM_CACHE_ROUTE_CAP
// caps the per-run plan, this guarantees eventual coverage across runs.
async function sortByLeastRecentlyWarmed(
  candidates: RoutePlan[],
): Promise<RoutePlan[]> {
  if (candidates.length === 0) return candidates;
  try {
    const supabase = createServiceClient();
    const keys = candidates.map((r) =>
      routeKey({
        origin: r.origin,
        destination: r.destination,
        depart: r.depart,
        returnDate: r.returnDate,
        currency: "USD",
      }),
    );
    // Single round-trip — fetch fetched_at for all candidate keys.
    const { data, error } = await supabase
      .from("flight_price_cache")
      .select("route_key, fetched_at")
      .in("route_key", keys);
    if (error) {
      console.warn(`[warm-prices] recency_lookup_error msg=${error.message}`);
      return candidates;
    }
    const recencyMap = new Map<string, number>();
    for (const row of data ?? []) {
      const r = row as { route_key: string; fetched_at: string };
      recencyMap.set(r.route_key, new Date(r.fetched_at).getTime());
    }
    return [...candidates].sort((a, b) => {
      const ak = routeKey({
        origin: a.origin,
        destination: a.destination,
        depart: a.depart,
        returnDate: a.returnDate,
        currency: "USD",
      });
      const bk = routeKey({
        origin: b.origin,
        destination: b.destination,
        depart: b.depart,
        returnDate: b.returnDate,
        currency: "USD",
      });
      const aTime = recencyMap.get(ak) ?? 0;
      const bTime = recencyMap.get(bk) ?? 0;
      return aTime - bTime;
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "unknown";
    console.warn(`[warm-prices] recency_lookup_exception msg=${msg}`);
    return candidates;
  }
}

async function handle(request: NextRequest): Promise<NextResponse> {
  if (!authorized(request)) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  const startedAt = Date.now();
  const url = new URL(request.url);
  const limitParam = url.searchParams.get("limit");
  const userLimit = limitParam ? Math.max(0, parseInt(limitParam, 10) || 0) : null;
  // Phase 03.6 HIST-05: ?expanded=1 widens the destination pool from the
  // top-30 climatology slice to the full 250-300 destination cluster, and
  // raises the per-run cap to WARM_CACHE_ROUTE_CAP (default 500). Rotation
  // by least-recently-warmed (read from flight_price_cache.fetched_at) so
  // coverage is eventually complete across consecutive cron runs.
  const expanded = url.searchParams.get("expanded") === "1";
  const baseHardCap = expanded ? WARM_CACHE_ROUTE_CAP : HARD_ROUTE_CAP;
  const effectiveLimit = userLimit ? Math.min(userLimit, baseHardCap) : baseHardCap;

  const today = new Date();
  const origins = await resolveOrigins();
  let fullPlan: RoutePlan[];
  if (expanded) {
    const destAirports = resolveAllDestinationAirports();
    // Build a flat plan for every (origin, dest) pair using the X window
    // only (today+30 → today+37 — aligned with the /deals FLEX default).
    // Skips the per-spot peak Z window because the expanded mode has no
    // per-spot climatology context.
    const departIso = formatYmd(addDays(today, 30));
    const returnIso = formatYmd(addDays(today, 37));
    const candidates: RoutePlan[] = [];
    for (const origin of origins) {
      for (const dest of destAirports) {
        if (dest === origin) continue;
        candidates.push({ origin, destination: dest, depart: departIso, returnDate: returnIso });
      }
    }
    // Rotation: order by least-recently-warmed first. Routes never warmed
    // come first (fetched_at = epoch). The flight_price_cache.fetched_at
    // column is our recency signal.
    fullPlan = await sortByLeastRecentlyWarmed(candidates);
  } else {
    // Homepage-critical routes FIRST (all origins × top-20 depart-month dests,
    // X window), then the broader /deals plan. Dedupe keeps the earlier
    // (homepage) copy, so the cap always covers every origin's homepage before
    // spending budget on /deals breadth or peak-season Z windows.
    const homepagePlan = buildHomepagePlan(
      origins,
      resolveHomepageDestinations(today),
      today,
    );
    const broaderPlan = buildRoutePlan(origins, resolveDestinations(today), today);
    fullPlan = dedupePlan([...homepagePlan, ...broaderPlan]);
  }
  const plan = fullPlan.slice(0, effectiveLimit);

  let succeeded = 0;
  let failed = 0;

  for (let i = 0; i < plan.length; i++) {
    const route = plan[i];
    // Skip routes beyond the 6-month horizon — airline inventory not loaded
    // yet, so Duffel either errors or returns placeholder-high prices.
    const daysOut =
      (new Date(route.depart + "T12:00:00Z").getTime() - Date.now()) / 86_400_000;
    if (daysOut > MAX_ADVANCE_DAYS) continue;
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
          // Cron always warms in USD — must be in the key so reads in USD hit.
          currency: "USD",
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
    skipped: fullPlan.length - plan.length, // rotation backlog for next run
    durationMs: Date.now() - startedAt,
    plannedTotal: fullPlan.length,
    origins: origins.length,
    expanded,
    cap: effectiveLimit,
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
