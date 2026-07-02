// src/lib/warm-windows.ts
// SHARED, SERVER-SAFE. Single source of truth for the (destination IATA,
// depart, return) windows the /deals FLEX default view reads on FIRST PAINT —
// before the live cheapest-day scan refines them. The L2 warm jobs (the
// nightly warm-prices cron and the on-demand warm-origin endpoint) MUST warm
// exactly these windows; otherwise the page's batch read keys drift from the
// warmed keys and every card cascades into a live Duffel fetch, surfacing
// "Find on Skyscanner" everywhere instead of a cached price.
//
// This delegates to flexCandidateWindows (lib/scoring.ts) — the SAME helper
// DealsClient's candidateWindowsByDestination uses — so the warmed set is
// provably identical to the priced set. Per destination cluster representative
// it emits up to FLEX_MAX_WINDIEST_DAYS windows: the ≤3 weekly (Saturday)
// windows spread across the spot's peak month. Cluster dedup mirrors the page
// (first findSpotsBestMonths entry per destinationId wins).

import { KITE_SPOTS } from "@/lib/spots-data";
import {
  findSpotsBestMonths,
  flexCandidateWindows,
  MIN_CLIMATOLOGY_HOURS_PER_DAY,
} from "@/lib/scoring";
import { buildDestinations, representativeAirport } from "@/lib/destinations";
import type { KiteSpot } from "@/types";

const FLEX_HORIZON_MONTHS = 6;
const TRIP_LEN = 7;

export interface DestWarmWindow {
  destination: string; // representative (commercial-hub) IATA — matches deals routeKey
  depart: string;
  returnDate: string;
}

// DealsClient's candidate windows for one spot: the ≤3 weekly windows in the
// spot's peak month, via the shared helper. Empty when the peak month has no
// bookable in-season window — caller supplies the entry-window fallback.
function firstPaintWindowsForSpot(
  spot: KiteSpot,
  monthIdx: number,
): Array<{ depart: string; returnDate: string }> {
  return flexCandidateWindows(spot, new Set([monthIdx]), TRIP_LEN).map((w) => ({
    depart: w.departISO,
    returnDate: w.returnISO,
  }));
}

// Top-N destination clusters by peak wind, each with the ≤3 first-paint windows
// the /deals default view reads. Deduped by destination cluster (first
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
    seen.add(destId);
    // Match the page's fallback: no bookable in-season window → warm the
    // entry's single peak-month window so the card's default read still hits.
    const windows = firstPaintWindowsForSpot(e.spot, e.monthIdx);
    const emitted =
      windows.length > 0
        ? windows
        : [{ depart: e.departISO, returnDate: e.returnISO }];
    for (const w of emitted) {
      out.push({ destination: iata, depart: w.depart, returnDate: w.returnDate });
    }
    if (seen.size >= topN) break;
  }
  return out;
}
