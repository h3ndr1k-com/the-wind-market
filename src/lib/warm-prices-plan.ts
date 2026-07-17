// src/lib/warm-prices-plan.ts
// PURE, SERVER-SAFE. The warm-prices cron's route planning: which
// (origin, destination, depart, return) windows to warm, in what priority
// order. The route handler (app/api/cron/warm-prices) only adds the I/O —
// origin resolution from Supabase, stalest-first reordering from L2 cache
// state, and the Duffel worker pool. Mirrors the warm-wind split, where the
// cron route is a thin wrapper over lib logic.
//
// Date convention: ymdLocal throughout — same as HomeClient's effectiveDepart
// and DealsClient/scoring.ts. The old UTC toISOString() keys coincided with
// local keys on Vercel (server tz = UTC) but drifted from the page's read
// keys whenever server tz ≠ UTC, and contradicted the repo-wide ymdLocal
// convention adopted after a documented day-drift bug.

import { KITE_SPOTS } from "@/lib/spots-data";
import { rankSpotsByClimatology } from "@/lib/scoring";
import { routeKey } from "@/lib/flight-cache";
import { buildDestinations, representativeAirport } from "@/lib/destinations";
import { dealsFirstPaintWindows } from "@/lib/warm-windows";
import { ymdLocal } from "@/lib/utils";
import type { KiteSpot } from "@/types";

export interface RoutePlan {
  origin: string;
  destination: string;
  depart: string;
  returnDate: string;
}

const TOP_SPOTS_PER_MONTH = 30;
// Matches HomeClient's TOP_N_LIVE — the homepage prices exactly this many
// climatology-ranked spots.
const TOP_HOMEPAGE_SPOTS = 20;
// Match the horizon cap in flight-api.ts — don't burn Duffel quota on dates
// past airline inventory loading.
const MAX_ADVANCE_DAYS = 180;

function ymdPlusDays(today: Date, days: number): string {
  const d = new Date(today);
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() + days);
  return ymdLocal(d);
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

// The homepage (HomeClient) prices its top-20 climatology spots for the DEPART
// month (today+30) over the X window only. Warm exactly those, across every
// origin, FIRST — so when the route cap binds it's the homepage routes that
// claim the budget and all origins' homepages hit warm cache, instead of the
// first ~3 origins eating the cap on broader /deals routes.
function resolveHomepageDestinations(today: Date): KiteSpot[] {
  const departMonth = new Date(ymdPlusDays(today, 30) + "T12:00:00").getMonth() + 1;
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

function buildHomepagePlan(origins: string[], today: Date): RoutePlan[] {
  const depart = ymdPlusDays(today, 30);
  const returnDate = ymdPlusDays(today, 37);
  const dests = resolveHomepageDestinations(today);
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

// Phase 03.6 HIST-05: every destination cluster's representative airport
// (~250-300 IATAs) × every origin, X window only (today+30 → today+37 —
// aligned with the /deals FLEX default). Skips the per-spot peak Z window
// because the expanded mode has no per-spot climatology context.
function buildExpandedPlan(origins: string[], today: Date): RoutePlan[] {
  const destAirports = new Set<string>();
  for (const dest of buildDestinations()) {
    const iata = representativeAirport(dest)?.toUpperCase().trim();
    if (iata) destAirports.add(iata);
  }
  const depart = ymdPlusDays(today, 30);
  const returnDate = ymdPlusDays(today, 37);
  const plan: RoutePlan[] = [];
  for (const origin of origins) {
    for (const dest of destAirports) {
      if (dest === origin) continue;
      plan.push({ origin, destination: dest, depart, returnDate });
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

export function planKey(r: RoutePlan): string {
  return routeKey({
    origin: r.origin,
    destination: r.destination,
    depart: r.depart,
    returnDate: r.returnDate,
    currency: "USD",
  });
}

// On-demand warm plan for one cold origin (the /deals all-null fallback):
// homepage X-window routes (top climatology spots for the DEPART month, keyed
// by nearestAirport — the key the homepage trending cards actually read) plus
// the first dealsCount /deals first-paint windows (keyed by
// representativeAirport). Deduped; the origin itself excluded.
//
// Two alignments vs the old inline version in the warm-origin route: depart-
// month climatology (the homepage ranks by its today+30 depart month, not the
// current month — current-month ranking warmed spots the homepage never
// shows), and the top-20 slice (not a top-40 scan) so the warmed set equals
// the priced set.
export function buildOriginWarmPlan(
  origin: string,
  today: Date,
  dealsCount: number,
): RoutePlan[] {
  const depart = ymdPlusDays(today, 30);
  const returnDate = ymdPlusDays(today, 37);
  const seen = new Set<string>();
  const out: RoutePlan[] = [];
  const push = (destination: string, d: string, r: string) => {
    const iata = destination.toUpperCase().trim();
    if (!iata || iata === origin) return;
    const k = `${iata}|${d}|${r}`;
    if (seen.has(k)) return;
    seen.add(k);
    out.push({ origin, destination: iata, depart: d, returnDate: r });
  };
  for (const spot of resolveHomepageDestinations(today)) {
    push(spot.nearestAirport, depart, returnDate);
  }
  for (const w of dealsFirstPaintWindows(dealsCount)) {
    push(w.destination, w.depart, w.returnDate);
  }
  return out;
}

// The full candidate pool for one warm run, deduped, homepage-first (so when
// the route cap binds the homepage routes claim the budget), with routes
// beyond the inventory horizon dropped. The caller applies stalest-first
// reordering (an L2 read) and the per-run cap on top.
export function buildWarmPlan(
  origins: string[],
  today: Date,
  expanded: boolean,
): { plan: RoutePlan[]; skippedHorizon: number } {
  const fullPlan = expanded
    ? buildExpandedPlan(origins, today)
    : dedupePlan([
        ...buildHomepagePlan(origins, today),
        ...buildDealsPlan(origins, TOP_SPOTS_PER_MONTH),
      ]);
  const horizonLimit = today.getTime() + MAX_ADVANCE_DAYS * 86_400_000;
  const plan = fullPlan.filter(
    (r) => new Date(r.depart + "T12:00:00Z").getTime() <= horizonLimit,
  );
  return { plan, skippedHorizon: fullPlan.length - plan.length };
}
