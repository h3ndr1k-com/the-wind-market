export type DealSortMode = "windValue" | "windOnly" | "bestPrice";

export interface DealSortMetrics {
  id: string;
  name: string;
  ridePct: number;
  // Displayed Wind Value on the card — calculateWindDealScore().displayStars.
  // Best Value ranks on this descending so list order matches the number users see.
  windValueSort: number;
  // Discount off this route's own 90-day typical fare, in percent. 0 when the
  // typical is unknown or the current fare isn't below it. Deal badges only.
  discountPct: number;
  // Absolute current fare (live, cached, mock, or distance estimate). Best
  // Deals ranks on this ascending. Best Value uses it only as a tie-break.
  price: number | null;
  // Origin-distance score (higher = closer). 0–100 from scoreProximity.
  proximityScore?: number;
}

/** Stage 1 membership: nearby and actually windy. No fares yet. */
export const NEARBY_WIND_PROXIMITY_WEIGHT = 0.55;
export const NEARBY_WIND_WIND_WEIGHT = 0.45;

/** Legacy blend weights — retained for calculateBestValueScore helpers/tests. */
export const BEST_VALUE_WIND_WEIGHT = 0.5;
export const BEST_VALUE_FARE_WEIGHT = 0.3;
export const BEST_VALUE_PROXIMITY_WEIGHT = 0.2;

/**
 * Headline ride %. 60% is the 4★ anchor on the 30%→1★ / 70%→5★ scale.
 * Kept for scoring/docs; Best Value no longer gates on this tier.
 */
export const HEADLINE_RIDE_PCT = 60;

/**
 * Predicted rideable daylight hours per 100 currency units — retained for the
 * /api/destinations response (`valueHoursPer100`). No longer a /deals ranking
 * key: Best Value ranks on displayed Wind Value.
 */
export function rideableHoursPer100({
  ridePct,
  tripDays,
  price,
}: {
  ridePct: number;
  tripDays: number;
  price: number | null;
}): number | null {
  if (price == null || !Number.isFinite(price) || price <= 0) return null;
  const safePct = Number.isFinite(ridePct) ? Math.max(0, Math.min(100, ridePct)) : 0;
  const safeDays = Number.isFinite(tripDays) ? Math.max(0, tripDays) : 0;
  const rideableHours = safeDays * 10 * (safePct / 100);
  return (rideableHours / price) * 100;
}

function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  if (value <= 0) return 0;
  if (value >= 1) return 1;
  return value;
}

/**
 * Cheaper fares score closer to 1. Bands match the card's absolute flight-value
 * stars below $800; above $800 the score keeps decaying so a $1,700 long-haul
 * does not tie a $900 mid-haul.
 */
export function fareAffordability01(cost: number): number {
  if (!Number.isFinite(cost) || cost <= 0) return 0;
  if (cost < 200) return 1;
  if (cost <= 400) return (5 - ((cost - 200) / 200)) / 5;
  if (cost <= 800) return (4 - ((cost - 400) / 400) * 2) / 5;
  if (cost >= 2500) return 0.02;
  return (1 - ((cost - 800) / 1700) * 0.9) / 5;
}

/**
 * Stage 1 Best Value membership: nearby + windy. Used to pick the visible
 * origin-aware pool so LHR and JFK do not share a global windiest-30 carousel.
 * Missing origin falls back to wind-only (no fake proximity).
 */
export function calculateNearbyWindScore(input: {
  ridePct: number;
  proximityScore?: number;
}): number {
  const wind = clamp01(
    (Number.isFinite(input.ridePct) ? input.ridePct : 0) / 100,
  );
  const hasProx =
    input.proximityScore != null && Number.isFinite(input.proximityScore);
  if (!hasProx) return wind;
  const prox = clamp01(input.proximityScore! / 100);
  return NEARBY_WIND_PROXIMITY_WEIGHT * prox + NEARBY_WIND_WIND_WEIGHT * wind;
}

/**
 * Keep the origin-nearby windy prefix. Does not look at fares — stage 2 ranks
 * that pool after estimates/live quotes are attached.
 */
export function selectBestValueCandidates<T>(
  rows: readonly T[],
  metric: (row: T) => { ridePct: number; proximityScore?: number },
  limit: number,
): T[] {
  const safeLimit = Math.max(0, Math.floor(limit));
  return [...rows]
    .sort((a, b) => {
      const ma = metric(a);
      const mb = metric(b);
      const sa = calculateNearbyWindScore(ma);
      const sb = calculateNearbyWindScore(mb);
      if (sa !== sb) return sb - sa;
      if (ma.ridePct !== mb.ridePct) return mb.ridePct - ma.ridePct;
      return (mb.proximityScore ?? 0) - (ma.proximityScore ?? 0);
    })
    .slice(0, safeLimit);
}

/**
 * Best Value order for the full candidate set. Does not drop far spots —
 * membership is the worldwide forecast pool; this only sorts it.
 */
export function rankBestValueTwoStage<T>(
  rows: readonly T[],
  metric: (row: T) => DealSortMetrics,
): T[] {
  const wrapped = rows.map((row) => ({ row, metrics: metric(row) }));
  return [...wrapped]
    .sort((a, b) => compareDealMetrics("windValue", a.metrics, b.metrics))
    .map((item) => item.row);
}

/**
 * Legacy blend: 50% wind + 30% cheap fare + 20% proximity.
 * Best Value list order no longer uses this — it ranks on displayed Wind Value.
 * Kept for helpers/tests that still exercise the blend math.
 */
export function calculateBestValueScore(input: {
  ridePct: number;
  price: number | null;
  proximityScore?: number;
}): number {
  const wind = clamp01(
    (Number.isFinite(input.ridePct) ? input.ridePct : 0) / 100,
  );
  const hasProx =
    input.proximityScore != null && Number.isFinite(input.proximityScore);
  const prox = hasProx ? clamp01(input.proximityScore! / 100) : null;
  const hasFare =
    input.price != null && Number.isFinite(input.price) && input.price > 0;
  const fare = hasFare ? fareAffordability01(input.price as number) : null;

  let wWind = BEST_VALUE_WIND_WEIGHT;
  let wProx = hasProx ? BEST_VALUE_PROXIMITY_WEIGHT : 0;
  let wFare = hasFare ? BEST_VALUE_FARE_WEIGHT : 0;
  const sum = wWind + wProx + wFare;
  if (sum <= 0) return wind;
  wWind /= sum;
  wProx /= sum;
  wFare /= sum;
  return wWind * wind + wProx * (prox ?? 0) + wFare * (fare ?? 0);
}

function hasUsablePrice(row: DealSortMetrics): boolean {
  return row.price != null && Number.isFinite(row.price) && row.price > 0;
}

function deterministicTie(a: DealSortMetrics, b: DealSortMetrics): number {
  if (a.ridePct !== b.ridePct) return b.ridePct - a.ridePct;
  const proxA = a.proximityScore ?? 0;
  const proxB = b.proximityScore ?? 0;
  if (proxA !== proxB) return proxB - proxA;
  const pa = a.price ?? Number.POSITIVE_INFINITY;
  const pb = b.price ?? Number.POSITIVE_INFINITY;
  if (pa !== pb) return pa - pb;
  const byName = a.name.localeCompare(b.name);
  return byName !== 0 ? byName : a.id.localeCompare(b.id);
}

/**
 * Best Value tie-breaks when displayed Wind Value is equal:
 * ridePct DESC → cheaper fare → closer proximity → name/id.
 */
function windValueTieBreak(a: DealSortMetrics, b: DealSortMetrics): number {
  if (a.ridePct !== b.ridePct) return b.ridePct - a.ridePct;
  const aHasPrice = hasUsablePrice(a);
  const bHasPrice = hasUsablePrice(b);
  if (aHasPrice !== bHasPrice) return aHasPrice ? -1 : 1;
  if (aHasPrice && bHasPrice && a.price !== b.price) {
    return (a.price as number) - (b.price as number);
  }
  const proxA = a.proximityScore ?? 0;
  const proxB = b.proximityScore ?? 0;
  if (proxA !== proxB) return proxB - proxA;
  const byName = a.name.localeCompare(b.name);
  return byName !== 0 ? byName : a.id.localeCompare(b.id);
}

export function compareDealMetrics(
  mode: DealSortMode,
  a: DealSortMetrics,
  b: DealSortMetrics,
): number {
  if (mode === "windOnly") return deterministicTie(a, b);

  if (mode === "bestPrice") {
    // "Best Deals": cheapest flights first. Missing fares sink below quoted
    // ones. Same-price ties fall back to wind then proximity.
    const aHasPrice = hasUsablePrice(a);
    const bHasPrice = hasUsablePrice(b);
    if (aHasPrice !== bHasPrice) return aHasPrice ? -1 : 1;
    if (aHasPrice && bHasPrice && a.price !== b.price) {
      return (a.price as number) - (b.price as number);
    }
    return deterministicTie(a, b);
  }

  // "Best Value": primary key = displayed Wind Value (card stars) DESC.
  // Proximity / fare / ride% only break ties when Wind Value is equal.
  if (a.windValueSort !== b.windValueSort) {
    return b.windValueSort - a.windValueSort;
  }
  return windValueTieBreak(a, b);
}
