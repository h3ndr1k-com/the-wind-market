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
// Execution: stalest-first (no cache row → expired → oldest fetched_at), so
// every run continues where coverage is thinnest — self-rotating, no cursor
// state. Lookups run at concurrency 2 (polite to Duffel) and stop launching
// once TIME_BUDGET_MS elapses, leaving headroom inside maxDuration=60 to
// flush writes and respond. Routes not attempted are reported in the
// response (skippedForTime / remaining), never silently dropped — the next
// hourly run picks them up.

import { NextRequest, NextResponse } from "next/server";
import { KITE_SPOTS } from "@/lib/spots-data";
import { rankSpotsByClimatology } from "@/lib/scoring";
import { fetchCheapestPrice } from "@/lib/flight-api";
import { setCachedPrice, type RouteKey, routeKey } from "@/lib/flight-cache";
import { createServiceClient } from "@/lib/supabase/server";
import { buildDestinations, representativeAirport } from "@/lib/destinations";
import { dealsFirstPaintWindows } from "@/lib/warm-windows";
import type { KiteSpot } from "@/types";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// Known user markets. Always unioned into the origin set (beta_signups
// origins first, these fill the remaining MAX_ORIGINS slots) so real markets
// like DUB get warmed even when no beta signup recorded that airport.
const FALLBACK_ORIGINS = ["JFK", "AMS", "LHR", "CDG", "MIA", "YUL", "DUB"];
const MAX_ORIGINS = 10;
const TOP_SPOTS_PER_MONTH = 30;
const HARD_ROUTE_CAP = 200;
// Stop launching new Duffel lookups after this much wall clock — leaves
// ~15s inside maxDuration=60 to finish in-flight lookups, flush the L2
// writes, and return the summary JSON instead of getting killed mid-run.
const TIME_BUDGET_MS = 45_000;
// Two lookups in flight at a time. Duffel lookups take 5-15s each; serial
// execution only got through ~15-20 routes before the 60s kill.
const WARM_CONCURRENCY = 2;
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

function formatYmd(d: Date): string {
  return d.toISOString().slice(0, 10);
}

function addDays(d: Date, days: number): Date {
  const out = new Date(d);
  out.setUTCDate(out.getUTCDate() + days);
  return out;
}

// Pulls distinct home airports from the profiles table if it exists, then
// from beta_signups (which is what we actually have in beta), then unions in
// FALLBACK_ORIGINS to fill remaining slots. Capped at MAX_ORIGINS.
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

    // Union fallback markets in AFTER user origins — beta signups claim
    // MAX_ORIGINS slots first, known markets (incl. DUB) fill the rest.
    for (const iata of FALLBACK_ORIGINS) {
      if (seen.size >= MAX_ORIGINS) break;
      seen.add(iata);
    }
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

interface RoutePlan {
  origin: string;
  destination: string;
  depart: string;
  returnDate: string;
}

// The broader /deals warm plan: every origin × the top-N destination clusters'
// FIRST-PAINT window. Uses the SAME dealsFirstPaintWindows source of truth the
// /deals page reads (see warm-windows.ts) so the warmed L2 keys equal the
// page's batch read keys. Previously this warmed weekly "Z" Saturdays that the
// page never read on first paint → cold L2 → "Find on Skyscanner" everywhere.
function buildDealsPlan(origins: string[], topN: number): RoutePlan[] {
  const windows = dealsFirstPaintWindows(topN);
  const plan: RoutePlan[] = [];
  for (const origin of origins) {
    for (const w of windows) {
      if (w.destination === origin) continue;
      plan.push({
        origin,
        destination: w.destination,
        depart: w.depart,
        returnDate: w.returnDate,
      });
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

function planKey(r: RoutePlan): string {
  return routeKey({
    origin: r.origin,
    destination: r.destination,
    depart: r.depart,
    returnDate: r.returnDate,
    currency: "USD",
  });
}

// Stalest-first ordering — the self-rotating cursor. Reads the L2 cache
// state for every candidate key and sorts:
//   tier 0: no cache row at all         (thinnest coverage — warm first)
//   tier 1: row exists but expired      (users currently see null)
//   tier 2: live row, oldest fetched_at (refresh last)
// Within a tier ties break by fetched_at, and the sort is stable, so among
// never-cached routes the builder's homepage-first order still wins. Each
// run naturally continues where the previous one left off — no cursor state.
async function sortStalestFirst(candidates: RoutePlan[]): Promise<RoutePlan[]> {
  if (candidates.length === 0) return candidates;
  try {
    const supabase = createServiceClient();
    const keys = candidates.map(planKey);
    const now = Date.now();
    const meta = new Map<string, { fetchedAt: number; expired: boolean }>();
    // Chunk the .in() reads — expanded mode can plan ~3k keys, too long for
    // one query string. A few round-trips of 200 keys is still cheap.
    const CHUNK = 200;
    for (let i = 0; i < keys.length; i += CHUNK) {
      const { data, error } = await supabase
        .from("flight_price_cache")
        .select("route_key, fetched_at, expires_at")
        .in("route_key", keys.slice(i, i + CHUNK));
      if (error) {
        console.warn(`[warm-prices] recency_lookup_error msg=${error.message}`);
        return candidates;
      }
      for (const row of data ?? []) {
        const r = row as {
          route_key: string;
          fetched_at: string;
          expires_at: string;
        };
        const expiresAt = new Date(r.expires_at).getTime();
        meta.set(r.route_key, {
          fetchedAt: new Date(r.fetched_at).getTime() || 0,
          expired: Number.isNaN(expiresAt) || expiresAt <= now,
        });
      }
    }
    const decorated = candidates.map((route, i) => {
      const m = meta.get(keys[i]);
      const tier = !m ? 0 : m.expired ? 1 : 2;
      return { route, tier, fetchedAt: m?.fetchedAt ?? 0 };
    });
    decorated.sort(
      (a, b) => a.tier - b.tier || a.fetchedAt - b.fetchedAt,
    );
    return decorated.map((d) => d.route);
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
    fullPlan = candidates;
  } else {
    // Homepage-critical routes FIRST (all origins × top-20 depart-month dests,
    // X window), then the broader /deals plan. Dedupe keeps the earlier
    // (homepage) copy — with the stable stalest-first sort below, homepage
    // routes still win ties among never-cached routes.
    const homepagePlan = buildHomepagePlan(
      origins,
      resolveHomepageDestinations(today),
      today,
    );
    const dealsPlan = buildDealsPlan(origins, TOP_SPOTS_PER_MONTH);
    fullPlan = dedupePlan([...homepagePlan, ...dealsPlan]);
  }

  // Drop routes beyond the 6-month horizon before sorting — airline inventory
  // isn't loaded yet, so Duffel errors or returns placeholder-high prices.
  const horizonLimit = Date.now() + MAX_ADVANCE_DAYS * 86_400_000;
  const inHorizon = fullPlan.filter(
    (r) => new Date(r.depart + "T12:00:00Z").getTime() <= horizonLimit,
  );
  const skippedHorizon = fullPlan.length - inHorizon.length;

  // Self-rotating cursor: never-cached → expired → oldest live rows. Sorted
  // BEFORE the cap, so the cap slices off the freshest routes, not a fixed
  // tail — successive runs walk the whole plan without any stored state.
  fullPlan = await sortStalestFirst(inHorizon);
  const plan = fullPlan.slice(0, effectiveLimit);

  let nextIndex = 0;
  let attempted = 0;
  let written = 0;
  let failed = 0;

  // Time-boxed worker pool. Each worker claims the next route unless the
  // budget is spent; no inter-request pacing — WARM_CONCURRENCY=2 is the
  // politeness bound (flight-api.ts additionally rate-limits Duffel calls).
  async function worker(): Promise<void> {
    while (Date.now() - startedAt < TIME_BUDGET_MS && nextIndex < plan.length) {
      const route = plan[nextIndex++];
      attempted += 1;
      try {
        // No maxStops arg → warms the uncapped tier (the common "no
        // preference" case), so most /deals visitors hit a cheapest-first
        // real price instead of an artificially ≤1-stop-capped one.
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
          written += 1;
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
    }
  }

  await Promise.all(
    Array.from({ length: WARM_CONCURRENCY }, () => worker()),
  );

  const skippedForTime = plan.length - attempted;
  const remaining = fullPlan.length - attempted;

  console.log(
    `[warm-prices] done planned=${plan.length} attempted=${attempted} written=${written} failed=${failed} skippedForTime=${skippedForTime} remaining=${remaining} ms=${Date.now() - startedAt}`,
  );

  return NextResponse.json({
    planned: plan.length, // this run's capped plan
    plannedTotal: fullPlan.length, // full in-horizon candidate pool
    attempted, // lookups actually launched before the time budget hit
    written, // L2 rows upserted
    failed, // Duffel returned nothing / errored
    skippedForTime, // planned but not attempted — time budget exhausted
    skippedHorizon, // dropped pre-sort: depart beyond MAX_ADVANCE_DAYS
    remaining, // backlog left for the next run (never silently truncated)
    durationMs: Date.now() - startedAt,
    timeBudgetMs: TIME_BUDGET_MS,
    concurrency: WARM_CONCURRENCY,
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
