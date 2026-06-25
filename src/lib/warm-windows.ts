// src/lib/warm-windows.ts
// SHARED, SERVER-SAFE. Single source of truth for the (destination IATA,
// depart, return) windows the /deals FLEX default view reads on FIRST PAINT —
// before the live cheapest-day scan refines them. The L2 warm jobs (the
// nightly warm-prices cron and the on-demand warm-origin endpoint) MUST warm
// exactly these windows; otherwise the page's batch read keys drift from the
// warmed keys and every card cascades into a live Duffel fetch, surfacing
// "Find on Skyscanner" everywhere instead of a cached price.
//
// This replicates DealsClient's candidateWindowsByDestination element-0 for the
// no-global-month-filter default:
//   findSpotsBestMonths(spots, 6, 7, 2) → per destination cluster representative,
//   enumerate(spot, 180, 7, 2, {peakMonth}, floor=2, step=1)[0]
// The constants below MUST stay equal to DealsClient's FLEX_HORIZON_MONTHS (6,
// no month filter), FLEX_DEFAULT_TRIP_LEN (7), MIN_CLIMATOLOGY_HOURS (2), and
// FLEX_CANDIDATE_FLOOR (2). If you change them on the page, change them here.

import { KITE_SPOTS } from "@/lib/spots-data";
import {
  findSpotsBestMonths,
  enumerateWeeklyWindowsForSpot,
  MIN_CLIMATOLOGY_HOURS_PER_DAY,
} from "@/lib/scoring";
import { buildDestinations, representativeAirport } from "@/lib/destinations";
import type { KiteSpot } from "@/types";

const FLEX_HORIZON_MONTHS = 6;
const TRIP_LEN = 7;
const CANDIDATE_FLOOR = 2;
const CANDIDATE_HORIZON = 180;

export interface DestWarmWindow {
  destination: string; // representative (commercial-hub) IATA — matches deals routeKey
  depart: string;
  returnDate: string;
}

// DealsClient's element-0 candidate window for one spot: the windiest bookable
// day in the spot's peak month (enumerate sorts by hours desc; within a single
// month every day ties, so this is the earliest in-season bookable day),
// relaxing the month filter only if the peak month yields nothing bookable.
function firstPaintWindowForSpot(
  spot: KiteSpot,
  monthIdx: number,
): { depart: string; returnDate: string } | null {
  let days = enumerateWeeklyWindowsForSpot(
    spot,
    CANDIDATE_HORIZON,
    TRIP_LEN,
    MIN_CLIMATOLOGY_HOURS_PER_DAY,
    new Set([monthIdx]),
    CANDIDATE_FLOOR,
    1, // daily step — any weekday, mirrors the page's candidate scan
  );
  if (days.length === 0) {
    days = enumerateWeeklyWindowsForSpot(
      spot,
      CANDIDATE_HORIZON,
      TRIP_LEN,
      MIN_CLIMATOLOGY_HOURS_PER_DAY,
      undefined,
      CANDIDATE_FLOOR,
      1,
    );
  }
  const w = days[0];
  return w ? { depart: w.departISO, returnDate: w.returnISO } : null;
}

// Top-N destination clusters by peak wind, each with the first-paint window the
// /deals default view reads. Deduped by destination cluster (first
// findSpotsBestMonths entry per destinationId wins — identical to the page's
// candidateWindowsByDestination), so warming these guarantees a cache hit.
export function dealsFirstPaintWindows(
  topN: number,
  spots: readonly KiteSpot[] = KITE_SPOTS,
): DestWarmWindow[] {
  const entries = findSpotsBestMonths(
    [...spots],
    FLEX_HORIZON_MONTHS,
    TRIP_LEN,
    MIN_CLIMATOLOGY_HOURS_PER_DAY,
  );
  const destById = new Map(buildDestinations().map((d) => [d.id, d]));
  const seen = new Set<string>();
  const out: DestWarmWindow[] = [];
  for (const e of entries) {
    const destId = e.spot.destinationId ?? e.spot.id;
    if (seen.has(destId)) continue;
    const dest = destById.get(destId);
    if (!dest) continue;
    const iata = representativeAirport(dest).toUpperCase().trim();
    if (!iata) continue;
    const w = firstPaintWindowForSpot(e.spot, e.monthIdx);
    if (!w) continue;
    seen.add(destId);
    out.push({ destination: iata, depart: w.depart, returnDate: w.returnDate });
    if (out.length >= topN) break;
  }
  return out;
}
