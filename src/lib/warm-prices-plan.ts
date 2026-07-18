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

import { routeKey } from "@/lib/flight-cache";
import { buildDestinations, representativeAirport } from "@/lib/destinations";
import { dealsFirstPaintWindows } from "@/lib/warm-windows";
import { ymdLocal } from "@/lib/utils";
import { trendingEntries, trendingTripWindow } from "@/lib/trending-window";

export interface RoutePlan {
  origin: string;
  destination: string;
  depart: string;
  returnDate: string;
}

const TOP_SPOTS_PER_MONTH = 30;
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

// The homepage Trending row's exact destination airports — the top-10 snapshot
// clusters for the current month (trending-window.ts), the SAME source the row
// displays. Deduped by nearestAirport IATA.
function resolveHomepageDestinations(today: Date): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const e of trendingEntries(today)) {
    const iata = e.nearestAirport?.toUpperCase().trim();
    if (!iata || seen.has(iata)) continue;
    seen.add(iata);
    out.push(iata);
  }
  return out;
}

// The homepage Trending warm targets: the top-10 snapshot airports + the shared
// PINNED window. The cron warms these through the DEAL ENGINE (priceRoutes),
// which writes the `flight_prices` table — the cache the Trending row actually
// reads via /api/flights/deal-prices. (The /deals worker pool below writes a
// DIFFERENT table, `flight_price_cache`; warming the homepage there never
// helped the row — it reads flight_prices.)
export function homepageWarmTargets(today: Date): {
  airports: string[];
  depart: string;
  returnDate: string;
} {
  const { depart, returnDate } = trendingTripWindow(today);
  return { airports: resolveHomepageDestinations(today), depart, returnDate };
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
// the homepage Trending routes (top-10 snapshot airports over the shared pinned
// window — the exact keys the row reads) plus the first dealsCount /deals
// first-paint windows (keyed by representativeAirport). Deduped; origin excluded.
export function buildOriginWarmPlan(
  origin: string,
  today: Date,
  dealsCount: number,
): RoutePlan[] {
  const { depart, returnDate } = trendingTripWindow(today);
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
  for (const iata of resolveHomepageDestinations(today)) {
    push(iata, depart, returnDate);
  }
  for (const w of dealsFirstPaintWindows(dealsCount)) {
    push(w.destination, w.depart, w.returnDate);
  }
  return out;
}

// The /deals warm plan for one run (the `flight_price_cache` worker pool),
// deduped, with routes beyond the inventory horizon dropped. The caller applies
// stalest-first reordering and the per-run cap on top. The homepage Trending
// row is warmed separately through the deal engine (see homepageWarmTargets)
// because it reads a different cache table.
export function buildWarmPlan(
  origins: string[],
  today: Date,
  expanded: boolean,
): { plan: RoutePlan[]; skippedHorizon: number } {
  const fullPlan = expanded
    ? buildExpandedPlan(origins, today)
    : dedupePlan(buildDealsPlan(origins, TOP_SPOTS_PER_MONTH));
  const horizonLimit = today.getTime() + MAX_ADVANCE_DAYS * 86_400_000;
  const plan = fullPlan.filter(
    (r) => new Date(r.depart + "T12:00:00Z").getTime() <= horizonLimit,
  );
  return { plan, skippedHorizon: fullPlan.length - plan.length };
}
