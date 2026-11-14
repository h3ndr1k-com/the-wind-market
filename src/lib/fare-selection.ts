// Pure fare selection shared by the deals card and Check flight. Both surfaces
// call quoteCheapestFare (lib/fare-quote.ts), which builds candidates from every
// provider and lets this module pick one, so the two can only differ by quote
// age, never by selection rule.
//
// Basis: every candidate is a USD total for the whole party on the exact
// requested dates. Display-currency conversion happens once, at the API
// boundary, for both surfaces.

import type { FlightPrice } from "@/types";

/** Stamped on every fare picked here. Cached rows without it are legacy. */
export const FARE_BASIS = "cheapest-any-stops-v1";

export type FareSource = NonNullable<FlightPrice["fareSource"]>;

export interface FareCandidate {
  source: FareSource;
  /** USD total for the whole party, exact requested dates. */
  totalUsd: number;
  /** Worst leg's connections, when known. */
  stops: number | null;
  price: FlightPrice;
}

// A fare above MARKET x the cheapest fare the market saw this month (same trip
// length) is not believable unless a second provider corroborates it.
export const MARKET_OUTLIER_MULTIPLIER = 2;
// Without a market reference, compare against the distance-model baseline.
// Two one-way tickets summed when no round trip exists run roughly double a
// round trip on long haul, so the split threshold is tighter.
//
// Scaled 2026-11-13 (2.5 → 4, 1.6 → 2.6) when the baseline model was re-fit:
// the old curve ran ~1.6× above real fares, so these keep the same dollar
// thresholds against the now-accurate baseline. Against 467 real route
// medians, 0.2% exceed 4× and ~1% exceed 2.6× — the same share as before.
export const BASELINE_OUTLIER_MULTIPLIER = 4;
export const SPLIT_BASELINE_OUTLIER_MULTIPLIER = 2.6;
// Another provider within this ratio of the chosen fare confirms it.
export const CORROBORATION_RATIO = 1.25;

export type FareOutlierReason = "above_market" | "above_baseline";

/** Cheapest candidate regardless of stop count; ties go to fewer stops. */
export function selectCheapestFare(candidates: readonly FareCandidate[]): FareCandidate | null {
  let best: FareCandidate | null = null;
  for (const c of candidates) {
    if (!Number.isFinite(c.totalUsd) || c.totalUsd <= 0) continue;
    if (
      !best ||
      c.totalUsd < best.totalUsd ||
      (c.totalUsd === best.totalUsd && (c.stops ?? Infinity) < (best.stops ?? Infinity))
    ) {
      best = c;
    }
  }
  return best;
}

export function fareOutlierReason(input: {
  totalUsd: number;
  isSplit?: boolean;
  baselineUsd?: number | null;
  marketUsd?: number | null;
}): FareOutlierReason | null {
  const { totalUsd, isSplit, baselineUsd, marketUsd } = input;
  if (!Number.isFinite(totalUsd) || totalUsd <= 0) return null;
  if (marketUsd != null && Number.isFinite(marketUsd) && marketUsd > 0) {
    return totalUsd > marketUsd * MARKET_OUTLIER_MULTIPLIER ? "above_market" : null;
  }
  if (baselineUsd != null && Number.isFinite(baselineUsd) && baselineUsd > 0) {
    const mult = isSplit ? SPLIT_BASELINE_OUTLIER_MULTIPLIER : BASELINE_OUTLIER_MULTIPLIER;
    return totalUsd > baselineUsd * mult ? "above_baseline" : null;
  }
  return null;
}

function provider(source: FareSource): "duffel" | "travelpayouts" {
  return source === "travelpayouts" ? "travelpayouts" : "duffel";
}

/** A second provider quoting within CORROBORATION_RATIO confirms the fare. */
export function isCorroborated(
  chosen: FareCandidate,
  candidates: readonly FareCandidate[],
): boolean {
  return candidates.some(
    (c) =>
      c !== chosen &&
      provider(c.source) !== provider(chosen.source) &&
      Number.isFinite(c.totalUsd) &&
      c.totalUsd <= chosen.totalUsd * CORROBORATION_RATIO,
  );
}

/** Outlier verdict for the chosen fare; null when corroborated or in range. */
export function assessSelectedFare(
  chosen: FareCandidate,
  candidates: readonly FareCandidate[],
  ctx: { baselineUsd: number | null; marketUsd: number | null },
): FareOutlierReason | null {
  if (isCorroborated(chosen, candidates)) return null;
  return fareOutlierReason({
    totalUsd: chosen.totalUsd,
    isSplit: chosen.source === "duffel_split",
    baselineUsd: ctx.baselineUsd,
    marketUsd: ctx.marketUsd,
  });
}

/** Canonical USD amount of a cached (USD) row. */
export function cachedFareUsd(price: FlightPrice): number | null {
  const amount =
    price.currency?.toUpperCase() === "USD"
      ? parseFloat(price.amount)
      : (price.amountUsd ?? parseFloat(price.amount));
  return Number.isFinite(amount) && amount > 0 ? amount : null;
}

export function isCurrentFareBasis(price: Pick<FlightPrice, "fareBasis">): boolean {
  return price.fareBasis === FARE_BASIS;
}

/**
 * Whether a cached row may be shown at all. Rows from the current selector
 * passed the outlier check when written. Legacy rows (Duffel-only, at most two
 * connections, sometimes two one-ways summed) are shown only when they are not
 * outliers against the route baseline.
 */
export function isUsableCachedFare(
  price: FlightPrice,
  ctx: { baselineUsd: number | null },
): boolean {
  if (price.isMock) return false;
  const usd = cachedFareUsd(price);
  if (usd == null) return false;
  if (isCurrentFareBasis(price)) return true;
  return (
    fareOutlierReason({
      totalUsd: usd,
      isSplit: price.isSplit,
      baselineUsd: ctx.baselineUsd,
    }) == null
  );
}
