// src/lib/candidate-windows.ts
// SHARED, SERVER-SAFE. The single derivation of per-destination candidate trip
// windows: for each destination cluster, ≤3 weekly (Saturday) windows from the
// cluster's winning spot via flexCandidateWindows, deduped first-entry-wins,
// with the entry's own peak-month window as the no-bookable-day fallback.
//
// Both sides of the cache seam call this — DealsClient's
// saturdayWindowsByDestination (the priced set) and warm-windows.ts'
// dealsFirstPaintWindows (the warmed set) — so their (depart, returnDate) keys
// cannot drift. Before this module existed the two derivations were maintained
// by hand in parallel and drifting keys shipped a real bug (warmed windows the
// page never read → every card cascaded to a live Duffel fetch).

import { flexCandidateWindows, type SpotBestMonth } from "@/lib/scoring";

export interface DestCandidateWindow {
  depart: string;
  returnDate: string;
  hoursPerDay: number;
}

// allowedMonthIdxs: user-forced month filter (page's month-flex mode). Omitted
// → each destination's own peak month, which is what the warm cron prices.
export function windowsByDestination(
  entries: readonly SpotBestMonth[],
  tripLenDays: number,
  allowedMonthIdxs?: Set<number> | null,
): Map<string, DestCandidateWindow[]> {
  const m = new Map<string, DestCandidateWindow[]>();
  for (const entry of entries) {
    const destId = entry.spot.destinationId ?? entry.spot.id;
    if (m.has(destId)) continue;
    const monthFilter = allowedMonthIdxs ?? new Set([entry.monthIdx]);
    const windows = flexCandidateWindows(entry.spot, monthFilter, tripLenDays).map(
      (w) => ({
        depart: w.departISO,
        returnDate: w.returnISO,
        hoursPerDay: w.hoursPerDay,
      }),
    );
    // Last-ditch: spot yielded no bookable in-season day (missing climatology).
    // Keep it on its peak-month entry so the card still renders a date.
    m.set(
      destId,
      windows.length > 0
        ? windows
        : [
            {
              depart: entry.departISO,
              returnDate: entry.returnISO,
              hoursPerDay: entry.hoursPerDay,
            },
          ],
    );
  }
  return m;
}
