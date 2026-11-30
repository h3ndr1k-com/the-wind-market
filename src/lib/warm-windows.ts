// src/lib/warm-windows.ts
// SHARED, SERVER-SAFE. Single source of truth for the (destination IATA,
// depart, return) windows the /deals FLEX default view reads on FIRST PAINT —
// before the live cheapest-day scan refines them. The L2 warm jobs (the
// scheduled warm-prices job) MUST warm
// exactly these windows; otherwise the page's batch read keys drift from the
// warmed keys and every card cascades into a live Duffel fetch, surfacing
// "Find on Skyscanner" everywhere instead of a cached price.
//
// The window derivation itself lives in lib/candidate-windows.ts —
// windowsByDestination — the SAME function DealsClient's
// saturdayWindowsByDestination calls, so the warmed set is structurally
// identical to the priced set (not merely identical by convention). This file
// only adds the warm-side concerns: destination-cluster → representative-hub
// IATA resolution and the topN cap.

import { KITE_SPOTS } from "@/lib/spots-data";
import { findSpotsBestMonths, MIN_CLIMATOLOGY_HOURS_PER_DAY } from "@/lib/scoring";
import { windowsByDestination } from "@/lib/candidate-windows";
import { buildDestinations, representativeAirport } from "@/lib/destinations";
import { filterRecommendableSpots } from "@/lib/paused-countries";
import type { KiteSpot } from "@/types";

const FLEX_HORIZON_MONTHS = 6;
const TRIP_LEN = 7;

export interface DestWarmWindow {
  destination: string; // representative (commercial-hub) IATA — matches deals routeKey
  depart: string;
  returnDate: string;
}

// Top-N destination clusters by peak wind, each with the ≤3 first-paint windows
// the /deals default view reads.
export function dealsFirstPaintWindows(
  topN: number,
  spots: readonly KiteSpot[] = KITE_SPOTS,
): DestWarmWindow[] {
  const eligible = filterRecommendableSpots([...spots]);
  const entries = findSpotsBestMonths(
    eligible,
    FLEX_HORIZON_MONTHS,
    TRIP_LEN,
    MIN_CLIMATOLOGY_HOURS_PER_DAY,
  );
  const byDest = windowsByDestination(entries, TRIP_LEN);
  const destById = new Map(
    buildDestinations(eligible).map((d) => [d.id, d]),
  );
  const out: DestWarmWindow[] = [];
  let clusters = 0;
  for (const [destId, windows] of byDest) {
    const dest = destById.get(destId);
    if (!dest) continue;
    const iata = representativeAirport(dest).toUpperCase().trim();
    if (!iata) continue;
    clusters++;
    for (const w of windows) {
      out.push({ destination: iata, depart: w.depart, returnDate: w.returnDate });
    }
    if (clusters >= topN) break;
  }
  return out;
}
