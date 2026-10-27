// src/app/api/cron/warm-prices/route.ts
// Vercel Cron endpoint: pre-warm the L2 (Supabase) flight-price cache nightly
// so testers see instant prices on /deals the moment they land.
//
// Auth: CRON_SECRET is required. Bearer must match. `x-vercel-cron` alone
// is not accepted (spoofable).
//
// Route planning (which windows, what priority) lives in
// lib/warm-prices-plan.ts — pure and unit-tested. This handler adds only the
// I/O: origin resolution from Supabase, stalest-first reordering from L2
// cache state, and the time-boxed Duffel worker pool. Mirrors the warm-wind
// cron's thin-route-over-lib shape.
//
// Execution: stalest-first (no cache row → expired → oldest fetched_at), so
// every run continues where coverage is thinnest — self-rotating, no cursor
// state. Lookups run at concurrency 2 (polite to Duffel) and stop launching
// once TIME_BUDGET_MS elapses, leaving headroom inside maxDuration=60 to
// flush writes and respond. Routes not attempted are reported in the
// response (skippedForTime / remaining), never silently dropped — the next
// run picks them up.

import { NextRequest, NextResponse } from "next/server";
import { authorizeCron } from "@/lib/cron-auth";
import { buildSkyscannerUrl, noResultsCacheTtlMs } from "@/lib/flight-api";
import { quoteCheapestFare } from "@/lib/fare-quote";
import {
  setCachedPrice,
  setCachedPriceMiss,
  type RouteKey,
} from "@/lib/flight-cache";
import { createServiceClient } from "@/lib/supabase/server";
import { priceRoutes } from "@/lib/pricing";
import {
  getMonthWindows,
  TRAVELPAYOUTS_CONFIGURED,
} from "@/lib/travelpayouts";
import type { FlightPrice } from "@/types";
import {
  buildWarmPlan,
  homepageWarmTargets,
  type RoutePlan,
} from "@/lib/warm-prices-plan";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// Known user markets. Always unioned into the origin set (beta_signups
// origins first, these fill the remaining MAX_ORIGINS slots) so real markets
// like DUB get warmed even when no beta signup recorded that airport.
const FALLBACK_ORIGINS = ["YUL", "JFK", "AMS", "LHR", "CDG", "MIA", "DUB"];
const MAX_ORIGINS = 10;
const HARD_ROUTE_CAP = 200;
// Stop launching new Duffel lookups after this much wall clock — leaves
// ~15s inside maxDuration=60 to finish in-flight lookups, flush the L2
// writes, and return the summary JSON instead of getting killed mid-run.
const TIME_BUDGET_MS = 45_000;
// Two lookups in flight at a time. Duffel lookups take 5-15s each; serial
// execution only got through ~15-20 routes before the 60s kill.
const WARM_CONCURRENCY = 2;
// Sub-budget for the homepage Trending warm (deal engine → flight_prices),
// spent before the /deals worker pool. One priceRoutes call per origin; origins
// past the budget are reached on a later run (their already-warm peers turn
// into ~free cache hits under the 7-day freshness window, so the cursor
// self-rotates without stored state). Leaves the rest of TIME_BUDGET_MS for
// /deals.
const HOMEPAGE_WARM_BUDGET_MS = 20_000;
// Hard cap on a single origin's batch. Duffel's HTTP abort is 130s (far past
// the 60s route limit), so a stalled leg must not pin the whole cron — and an
// origin full of persistent misses (routes with no inventory, re-priced every
// run since flight_prices doesn't negative-cache) can't starve later origins.
// priceRoutes writes each resolved fare via setCurrentPrice as it lands, so
// anything that finished before the cap still persisted.
const HOMEPAGE_PER_ORIGIN_MS = 10_000;
// priceRoutes re-uses a flight_prices row this fresh instead of re-pricing —
// matches the Trending row's cacheDays:7, so steady-state runs are cache-cheap.
const HOMEPAGE_FRESH_MS = 7 * 24 * 60 * 60 * 1000;
// Phase 03.6 HIST-05: expand warm coverage from top-30 destinations to all
// destinations × all beta-signup origins. Cap per-run at WARM_CACHE_ROUTE_CAP
// (default 500). When the cap binds, rotate by least-recently-warmed so
// coverage is eventually complete across runs.
const WARM_CACHE_ROUTE_CAP: number = (() => {
  const env = parseInt(process.env.WARM_CACHE_ROUTE_CAP ?? "", 10);
  if (Number.isFinite(env) && env > 0) return env;
  return 500;
})();

// Pulls distinct home airports from the profiles table if it exists, then
// from beta_signups (which is what we actually have in beta), then unions in
// FALLBACK_ORIGINS to fill remaining slots. Capped at MAX_ORIGINS.
async function resolveOrigins(): Promise<string[]> {
  try {
    const supabase = createServiceClient();
    // Product-critical launch markets are guaranteed a slot. Previously ten
    // profile airports could fill the cap before YUL was unioned, making the
    // Montreal acceptance search permanently cold.
    const seen = new Set<string>(FALLBACK_ORIGINS);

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

    return Array.from(seen).slice(0, MAX_ORIGINS);
  } catch (err) {
    console.warn(
      `[warm-prices] origin_resolve_failed msg=${err instanceof Error ? err.message : "unknown"} — using fallback origins`,
    );
    return FALLBACK_ORIGINS.slice(0, MAX_ORIGINS);
  }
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
    const logicalKey = (
      origin: string,
      destination: string,
      depart: string,
      returnDate: string | null,
    ) => {
      const tripDays = returnDate
        ? Math.round(
            (new Date(`${returnDate}T12:00:00Z`).getTime() -
              new Date(`${depart}T12:00:00Z`).getTime()) /
              86_400_000,
          )
        : "OW";
      return `${origin.toUpperCase()}|${destination.toUpperCase()}|${depart.slice(0, 7)}|${tripDays}`;
    };
    const keys = candidates.map((route) =>
      logicalKey(
        route.origin,
        route.destination,
        route.depart,
        route.returnDate,
      ),
    );
    const now = Date.now();
    const meta = new Map<string, { fetchedAt: number; expired: boolean }>();
    const destinations = [
      ...new Set(candidates.map((route) => route.destination.toUpperCase())),
    ];
    const origins = [
      ...new Set(candidates.map((route) => route.origin.toUpperCase())),
    ];
    const months = candidates.map((route) => route.depart.slice(0, 7)).sort();
    const firstDepart = `${months[0]}-01`;
    const afterLast = new Date(
      `${months[months.length - 1]}-01T12:00:00Z`,
    );
    afterLast.setUTCMonth(afterLast.getUTCMonth() + 1);
    const afterLastDepart = afterLast.toISOString().slice(0, 10);
    // Query the logical discovery dimensions, not exact route keys. TP warming
    // writes the provider's actual cheapest week, which is intentionally
    // different from the planner's anchor Saturday but still satisfies the
    // same month + trip-length cache key.
    const CHUNK = 100;
    for (let i = 0; i < destinations.length; i += CHUNK) {
      const { data, error } = await supabase
        .from("flight_price_cache")
        .select("route_key, origin, destination, depart, return_date, fetched_at, expires_at")
        .in("origin", origins)
        .in("destination", destinations.slice(i, i + CHUNK))
        .gte("depart", firstDepart)
        .lt("depart", afterLastDepart);
      if (error) {
        console.warn(`[warm-prices] recency_lookup_error msg=${error.message}`);
        return candidates;
      }
      for (const row of data ?? []) {
        const r = row as {
          route_key: string;
          origin: string;
          destination: string;
          depart: string;
          return_date: string | null;
          fetched_at: string;
          expires_at: string;
        };
        // Cron warms the uncapped tier. A nonstop/CAP row does not mean the
        // logical uncapped discovery key is covered.
        if (/\|(NS|CAP1|CAP2)$/.test(r.route_key)) continue;
        // Cron warms 1 adult. A multi-pax row does not cover that key.
        const pax = r.route_key.match(/\|P(\d+)(?:\|(?:NS|CAP1|CAP2))?$/);
        if (pax && pax[1] !== "1") continue;
        const expiresAt = new Date(r.expires_at).getTime();
        const key = logicalKey(
          r.origin,
          r.destination,
          r.depart,
          r.return_date,
        );
        const fetchedAt = new Date(r.fetched_at).getTime() || 0;
        const existing = meta.get(key);
        if (existing && existing.fetchedAt >= fetchedAt) continue;
        meta.set(key, {
          fetchedAt,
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
  const auth = authorizeCron(request);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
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

  // --- Homepage Trending warm (deal engine → flight_prices) ---
  // The Trending row reads the flight_prices table via /api/flights/deal-prices,
  // NOT the flight_price_cache table the /deals worker pool below writes. Warm
  // the exact top-10 snapshot airports × each origin for the pinned window so
  // the homepage loads from cache. priceRoutes writes flight_prices as it
  // resolves (cache → Travelpayouts → Duffel); the 7-day freshness makes repeat
  // runs cache-cheap and lets the origin cursor self-rotate. Skipped in
  // ?expanded=1 backfill mode (that run is a /deals-only sweep).
  const homepage = homepageWarmTargets(today);
  let homepageWritten = 0;
  let homepageAttempted = 0;
  let homepageOrigins = 0;
  if (!expanded) {
    for (const origin of origins) {
      if (Date.now() - startedAt > HOMEPAGE_WARM_BUDGET_MS) break;
      const dests = homepage.airports.filter((a) => a !== origin);
      if (dests.length === 0) continue;
      homepageOrigins += 1;
      homepageAttempted += dests.length;
      try {
        // Race the batch against a per-origin cap: a stalled Duffel leg can't
        // exceed the run's time budget, and already-resolved fares persisted
        // via setCurrentPrice regardless of whether the race times out.
        const priced = await Promise.race([
          priceRoutes(origin, dests, homepage.depart, homepage.returnDate, {
            currentPriceMaxAgeMs: HOMEPAGE_FRESH_MS,
            // Do not spend the live-provider budget before the Deals worker
            // begins. Cached/TP fares are sufficient for homepage discovery;
            // exact live checks happen on commitment.
            allowLive: false,
          }),
          new Promise<null>((r) => setTimeout(() => r(null), HOMEPAGE_PER_ORIGIN_MS)),
        ]);
        if (priced) {
          for (const p of priced.values()) if (!p.priceUnavailable) homepageWritten += 1;
        }
      } catch (err) {
        console.warn(
          `[warm-prices] homepage_warm_failed origin=${origin} msg=${err instanceof Error ? err.message : "unknown"}`,
        );
      }
    }
  }

  const { plan: inHorizon, skippedHorizon } = buildWarmPlan(
    origins,
    today,
    expanded,
  );

  // Self-rotating cursor: never-cached → expired → oldest live rows. Sorted
  // BEFORE the cap, so the cap slices off the freshest routes, not a fixed
  // tail — successive runs walk the whole plan without any stored state.
  const fullPlan = await sortStalestFirst(inHorizon);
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
        // Discovery cache primary source: Travelpayouts' recent REAL cached
        // fares for this route/month/trip length. The previous warmer only
        // called Duffel; a production run found 43 TP fares for the homepage
        // and then wrote 0/59 Deals rows because every Duffel lookup failed.
        // Persist the provider's actual depart/return dates. The discovery
        // reader matches by month + trip length, so it can reuse this fare for
        // any flexible week in the same search month.
        const tripLengthDays = Math.round(
          (new Date(`${route.returnDate}T12:00:00Z`).getTime() -
            new Date(`${route.depart}T12:00:00Z`).getTime()) /
            86_400_000,
        );
        const monthWindows = TRAVELPAYOUTS_CONFIGURED
          ? await getMonthWindows(
              route.origin,
              route.destination,
              route.depart.slice(0, 7),
              tripLengthDays,
              null,
              0,
            )
          : null;
        const tpWindow = monthWindows?.[0];
        if (tpWindow) {
          const price: FlightPrice = {
            amount: tpWindow.value.toFixed(2),
            amountUsd: tpWindow.value,
            currency: "USD",
            isRoundTrip: true,
            deepLinkUrl:
              tpWindow.ticketLink ||
              buildSkyscannerUrl(
                route.origin,
                route.destination,
                tpWindow.departDate,
                tpWindow.returnDate,
              ),
            flightOfferId: "",
            lastTicketingDate: null,
            outboundStops: tpWindow.numConnections,
            returnStops: tpWindow.numConnections,
            fareSource: "travelpayouts",
          };
          await setCachedPrice(
            {
              origin: route.origin,
              destination: route.destination,
              depart: tpWindow.departDate,
              returnDate: tpWindow.returnDate,
              currency: "USD",
              adults: 1,
            },
            price,
          );
          written += 1;
          continue;
        }

        // Month cache miss: quote the planned exact window through the same
        // path the deals card and Check flight use. Bounded by
        // WARM_CONCURRENCY=2. No maxStops → the uncapped tier (cheapest fare
        // across every stop count).
        const result = await quoteCheapestFare({
          origin: route.origin,
          destination: route.destination,
          depart: route.depart,
          returnDate: route.returnDate,
          adults: 1,
          maxStops: null,
        });
        const key: RouteKey = {
          origin: route.origin,
          destination: route.destination,
          depart: route.depart,
          returnDate: route.returnDate,
          currency: "USD",
          adults: 1,
        };
        if (result.price) {
          await setCachedPrice(key, result.price);
          written += 1;
        } else {
          // no_results / unreliable_quote / transient — counts as failed for
          // the summary. The marker also replaces any legacy fare row for
          // this exact key; only no_results hides the card.
          failed += 1;
          const reason = result.reason ?? "no_results";
          const durable = reason === "no_results" || reason === "unreliable_quote";
          await setCachedPriceMiss(
            key,
            reason,
            durable ? noResultsCacheTtlMs(route.depart) : undefined,
            { estimateUsd: result.estimateUsd ?? null },
          );
        }
      } catch (err) {
        failed += 1;
        await setCachedPriceMiss(
          {
            origin: route.origin,
            destination: route.destination,
            depart: route.depart,
            returnDate: route.returnDate,
            currency: "USD",
            adults: 1,
          },
          "warm_exception",
        );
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
    `[warm-prices] done planned=${plan.length} attempted=${attempted} written=${written} failed=${failed} skippedForTime=${skippedForTime} remaining=${remaining} homepage=${homepageWritten}/${homepageAttempted} across ${homepageOrigins} origins ms=${Date.now() - startedAt}`,
  );

  return NextResponse.json({
    // Homepage Trending warm (deal engine → flight_prices).
    homepageOrigins, // origins warmed this run before the sub-budget hit
    homepageAttempted, // (origin, dest) pairs priced
    homepageWritten, // real prices written to flight_prices
    planned: plan.length, // this run's capped /deals plan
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
