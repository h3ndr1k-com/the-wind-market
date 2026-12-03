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
export const FARE_BASIS = "cheapest-any-stops-route-typical-v2";

export type FareSource = NonNullable<FlightPrice["fareSource"]>;

export interface FareCandidate {
  source: FareSource;
  /** USD total for the whole party, exact requested dates. */
  totalUsd: number;
  /** Worst leg's connections, when known. */
  stops: number | null;
  price: FlightPrice;
}

export const ROUTE_TYPICAL_OUTLIER_MULTIPLIER = 2;
// Another provider within this ratio of the chosen fare confirms it.
export const CORROBORATION_RATIO = 1.25;

export type FareOutlierReason = "above_route_typical";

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
  typicalUsd?: number | null;
}): FareOutlierReason | null {
  const { totalUsd, typicalUsd } = input;
  if (!Number.isFinite(totalUsd) || totalUsd <= 0) return null;
  if (typicalUsd == null || !Number.isFinite(typicalUsd) || typicalUsd <= 0) return null;
  return totalUsd > typicalUsd * ROUTE_TYPICAL_OUTLIER_MULTIPLIER
    ? "above_route_typical"
    : null;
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
  ctx: {
    totalUsd: number;
    typicalUsd: number | null;
    corroborated: boolean;
  },
): FareOutlierReason | null {
  if (ctx.corroborated) return null;
  return fareOutlierReason({ totalUsd: ctx.totalUsd, typicalUsd: ctx.typicalUsd });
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
 * passed the outlier check when written. Legacy rows are checked against the
 * route typical before they are shown.
 */
export function isUsableCachedFare(
  price: FlightPrice,
  ctx: { typicalUsd?: number | null; adults?: number },
): boolean {
  if (price.isMock) return false;
  const usd = cachedFareUsd(price);
  if (usd == null) return false;
  if (isCurrentFareBasis(price)) return true;
  // The route typical is per passenger; the cached amount is the party total.
  const perSeat = ctx.typicalUsd ?? price.median90d;
  return (
    fareOutlierReason({
      totalUsd: usd,
      typicalUsd: perSeat != null ? perSeat * Math.max(1, ctx.adults ?? 1) : null,
    }) == null
  );
}
