// src/lib/deal-window-resolver.ts
// PURE. Which dates a /deals card advertises, scores, and prices — the
// decision logic that used to live inline in DealsClient's memo chain, where
// the node-only vitest setup could never reach it.
//
// Three rules, one file:
//   windSignalPct     — the live-forecast-else-climatology wind signal every
//                       window comparison uses.
//   pickWindiestWindow— the STARRED window: stars, the wind floor, the month
//                       badge, and the pre-price date lookup all read the
//                       same window (scoring one window while advertising
//                       another was the Jobos-tops-DUB bug).
//   pickBestRoiWindow — the cheapest-day pick once prices land: maximize
//                       windPct ÷ price; on an ROI tie (flat/dead wind) the
//                       cheaper day wins.
//   resolveDealWindow — the fallback chain every consumer of "what dates for
//                       this destination" must go through. Divergence here
//                       mismatches routeKeys and silently double-fetches
//                       (took an evening to track the first time).

import type { DestCandidateWindow } from "@/lib/candidate-windows";
import { climatologyRideablePct } from "@/lib/climatology-pct";

export interface TripWindow {
  depart: string;
  returnDate: string;
}

// Live wind % for the exact window when inside the ~14-day forecast horizon
// (liveWindPct != null), else climatology hours/day (0–10) scaled to 0–100 —
// flat across a month, so beyond the horizon comparisons fall to price.
export function windSignalPct(
  liveWindPct: number | null,
  hoursPerDay: number,
): number {
  return liveWindPct != null
    ? liveWindPct
    : climatologyRideablePct(hoursPerDay);
}

// The windiest bookable candidate — the card's advertised/scored window until
// real prices pick the ROI winner. Returns null on an empty candidate list.
export function pickWindiestWindow(
  candidates: readonly DestCandidateWindow[],
  liveWindPctOf: (c: DestCandidateWindow) => number | null,
): DestCandidateWindow | null {
  let best: DestCandidateWindow | null = null;
  let bestSignal = -1;
  for (const c of candidates) {
    const signal = windSignalPct(liveWindPctOf(c), c.hoursPerDay);
    if (signal > bestSignal) {
      bestSignal = signal;
      best = c;
    }
  }
  return best;
}

// The cheapest-day pick: among a destination's candidate days, the one that
// maximizes wind-per-dollar. Skips unpriced candidates (priceOf → null);
// returns null until at least one candidate has a price.
export function pickBestRoiWindow(
  candidates: readonly DestCandidateWindow[],
  priceOf: (w: TripWindow) => number | null,
  liveWindPctOf: (c: DestCandidateWindow) => number | null,
): TripWindow | null {
  const EPS = 1e-9;
  let bestRoi = -Infinity;
  let bestPrice = Infinity;
  let best: TripWindow | null = null;
  for (const c of candidates) {
    const amount = priceOf({ depart: c.depart, returnDate: c.returnDate });
    if (amount == null || !Number.isFinite(amount) || amount <= 0) continue;
    const windPct = windSignalPct(liveWindPctOf(c), c.hoursPerDay);
    const roi = windPct / amount;
    // Higher ROI wins; on an ROI tie (flat/zero wind) the cheaper day wins.
    if (roi > bestRoi + EPS || (Math.abs(roi - bestRoi) <= EPS && amount < bestPrice)) {
      bestRoi = roi;
      bestPrice = amount;
      best = { depart: c.depart, returnDate: c.returnDate };
    }
  }
  return best;
}

export interface DealWindowSources {
  // 1. best-ROI priced candidate week (once prices land),
  best: ReadonlyMap<string, TripWindow>;
  // 2. windiest bookable candidate week (pre-price fallback, flex mode) —
  //    the SAME starred window the card's wind % and floor were computed on,
  //    so advertised dates = scored dates until prices pick the ROI winner,
  starred: ReadonlyMap<string, TripWindow>;
  // 3. earliest bookable candidate,
  candidates: ReadonlyMap<string, readonly DestCandidateWindow[]>;
  // 4. global trip window (fixed-date mode / bare URL).
  fallback: TripWindow;
}

export function resolveDealWindow(
  destId: string,
  s: DealWindowSources,
): TripWindow {
  const best = s.best.get(destId);
  if (best) return best;
  const starred = s.starred.get(destId);
  if (starred) return starred;
  const candidates = s.candidates.get(destId);
  if (candidates && candidates.length > 0) {
    return { depart: candidates[0].depart, returnDate: candidates[0].returnDate };
  }
  return s.fallback;
}
