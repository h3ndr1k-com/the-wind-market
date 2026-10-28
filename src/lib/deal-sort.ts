export type DealSortMode = "windValue" | "windOnly" | "bestPrice";

export interface DealSortMetrics {
  id: string;
  name: string;
  ridePct: number;
  // Displayed Wind Value on the card — calculateWindDealScore().displayStars
  // (same number, no extra rounding). Best Value ranks on this descending so
  // list order matches the number users see; equal stars fall through to
  // cheapest-fare tie-break.
  windValueSort: number;
  // Discount off this route's own 90-day typical fare, in percent. 0 when the
  // typical is unknown or the current fare isn't below it. Deal badges only.
  discountPct: number;
  // Absolute current fare (live, cached, mock, or distance estimate). Best
  // Deals ranks on this ascending after stop penalty. Best Value uses it as the
  // first tie-break when displayed Wind Value stars match (also stop-adjusted).
  price: number | null;
  // Worst-leg stop count from the chosen offer (0 = nonstop). Used to inflate
  // fare for ranking so a cheap multi-stop does not unfairly beat shorter trips.
  stops?: number | null;
  // Origin-distance score (higher = closer). 0–100 from scoreProximity.
  proximityScore?: number;
}

/**
 * Per-stop multiplier applied to fare for Best Value / Best Deals ranking
 * (and Wind Value stars when the same adjusted fare is passed into
 * calculateWindDealScore). 25% per stop: a 2-stop $400 ranks like $600 so it
 * does not look like a steal vs a nonstop ~$500.
 */
export const STOP_RANK_PENALTY_PER_STOP = 0.25;

/**
 * Fare used for ranking honesty. Unknown/missing stops → no penalty (estimates
 * and pre-quote placeholders stay unpenalized until a real itinerary arrives).
 */
export function rankAdjustedFare(
  price: number | null,
  stops: number | null | undefined,
): number | null {
  if (price == null || !Number.isFinite(price) || price <= 0) return null;
  const s =
    stops != null && Number.isFinite(stops) && stops > 0 ? Math.floor(stops) : 0;
  return price * (1 + STOP_RANK_PENALTY_PER_STOP * s);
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

function rankFare(row: DealSortMetrics): number {
  return (
    rankAdjustedFare(row.price, row.stops) ?? Number.POSITIVE_INFINITY
  );
}

function deterministicTie(a: DealSortMetrics, b: DealSortMetrics): number {
  if (a.ridePct !== b.ridePct) return b.ridePct - a.ridePct;
  const proxA = a.proximityScore ?? 0;
  const proxB = b.proximityScore ?? 0;
  if (proxA !== proxB) return proxB - proxA;
  const pa = rankFare(a);
  const pb = rankFare(b);
  if (pa !== pb) return pa - pb;
  // Fewer stops beat equal adjusted fares (known itinerary only).
  const sa = a.stops ?? -1;
  const sb = b.stops ?? -1;
  if (sa !== sb && sa >= 0 && sb >= 0) return sa - sb;
  const byName = a.name.localeCompare(b.name);
  return byName !== 0 ? byName : a.id.localeCompare(b.id);
}

/**
 * Best Value tie-breaks when displayed Wind Value is equal:
 * cheaper stop-adjusted fare → fewer stops → ridePct DESC → closer → name/id.
 * Same card stars (e.g. three 2.9★ Caribbean trips) must rank cheapest first.
 */
function windValueTieBreak(a: DealSortMetrics, b: DealSortMetrics): number {
  const aHasPrice = hasUsablePrice(a);
  const bHasPrice = hasUsablePrice(b);
  if (aHasPrice !== bHasPrice) return aHasPrice ? -1 : 1;
  if (aHasPrice && bHasPrice) {
    const pa = rankFare(a);
    const pb = rankFare(b);
    if (pa !== pb) return pa - pb;
    const sa = a.stops ?? -1;
    const sb = b.stops ?? -1;
    if (sa !== sb && sa >= 0 && sb >= 0) return sa - sb;
  }
  if (a.ridePct !== b.ridePct) return b.ridePct - a.ridePct;
  const proxA = a.proximityScore ?? 0;
  const proxB = b.proximityScore ?? 0;
  if (proxA !== proxB) return proxB - proxA;
  const byName = a.name.localeCompare(b.name);
  return byName !== 0 ? byName : a.id.localeCompare(b.id);
}

/** Re-sort a fixed discovery page by the Wind Value users see on cards. */
export function sortRowsByDisplayedWindValue<T>(
  rows: readonly T[],
  metric: (row: T) => DealSortMetrics,
): T[] {
  return [...rows].sort((a, b) =>
    compareDealMetrics("windValue", metric(a), metric(b)),
  );
}

/**
 * Page membership after flight filters. Filter (hide no-flight) FIRST, then
 * take `pageSize`. Slicing the ranked prefix and then dropping hidden cards
 * is what left /deals with 8 results instead of 10.
 */
export function takeVisibleDealPage<T>(
  rankedVisible: readonly T[],
  pageSize: number,
): T[] {
  const limit = Math.max(0, Math.floor(pageSize));
  return rankedVisible.slice(0, limit);
}

/**
 * Stable discovery page, then one fare-final re-rank.
 *
 * - First paint / fares still streaming: keep the previous order (estimate
 *   rank), drop ids that disappeared (no-flight), backfill from `rankedIds`
 *   so the page stays full without reshuffling.
 * - Fares final: replace with the ranked prefix (one atomic re-rank).
 * - Load more: freeze the previous prefix and append the next ranked ids.
 */
export function publishDealPage(input: {
  previousIds: readonly string[];
  previousPageSize: number;
  rankedIds: readonly string[];
  pageSize: number;
  faresFinal: boolean;
  /** True after the one fare-final re-rank has already been published. */
  alreadyPublishedFinal?: boolean;
}): string[] {
  const pageSize = Math.max(0, Math.floor(input.pageSize));
  const previousPageSize = Math.max(0, Math.floor(input.previousPageSize));
  const ranked = input.rankedIds;
  const next = ranked.slice(0, pageSize);
  const expanded =
    pageSize > previousPageSize && input.previousIds.length > 0;

  if (expanded) {
    const prefix = input.previousIds.slice(0, previousPageSize);
    const prefixSet = new Set(prefix);
    const more = ranked.filter((id) => !prefixSet.has(id));
    const need = pageSize - prefix.length;
    return [...prefix, ...more.slice(0, Math.max(0, need))];
  }

  const holdStable =
    input.previousIds.length > 0 &&
    (!input.faresFinal || input.alreadyPublishedFinal);
  if (holdStable) {
    const allowed = new Set(ranked);
    const kept = input.previousIds.filter((id) => allowed.has(id));
    const seen = new Set(kept);
    for (const id of ranked) {
      if (kept.length >= pageSize) break;
      if (seen.has(id)) continue;
      kept.push(id);
      seen.add(id);
    }
    return kept.slice(0, pageSize);
  }

  return next;
}

/**
 * Wind Value display order that keeps Load more stable: full re-sort until the
 * user scrolls down or expands the page; then freeze the prefix and only sort
 * newly appended destination ids.
 */
export function mergeWindValueDisplayOrder(input: {
  previousOrder: readonly string[];
  cohortIds: readonly string[];
  previousVisibleCount: number;
  nextVisibleCount: number;
  scrolledDown: boolean;
  sortIds: (ids: string[]) => string[];
}): string[] {
  const target = input.cohortIds.slice(0, input.nextVisibleCount);
  const expanded = input.nextVisibleCount > input.previousVisibleCount;

  if (expanded && input.previousOrder.length > 0) {
    const prefixLen = input.previousVisibleCount;
    const prefix = input.previousOrder.slice(0, prefixLen);
    const prefixSet = new Set(prefix);
    const appended = target.filter((id) => !prefixSet.has(id));
    return [...prefix, ...input.sortIds(appended)];
  }

  if (input.scrolledDown && input.previousOrder.length > 0) {
    const rank = new Map(input.previousOrder.map((id, index) => [id, index]));
    return [...target].sort(
      (a, b) => (rank.get(a) ?? 9999) - (rank.get(b) ?? 9999),
    );
  }

  return input.sortIds(target);
}

export function compareDealMetrics(
  mode: DealSortMode,
  a: DealSortMetrics,
  b: DealSortMetrics,
): number {
  if (mode === "windOnly") return deterministicTie(a, b);

  if (mode === "bestPrice") {
    // "Best Deals": cheapest stop-adjusted fares first. A 2-stop bargain does
    // not beat a slightly pricier nonstop on sticker price alone. Missing
    // fares sink below quoted ones.
    const aHasPrice = hasUsablePrice(a);
    const bHasPrice = hasUsablePrice(b);
    if (aHasPrice !== bHasPrice) return aHasPrice ? -1 : 1;
    if (aHasPrice && bHasPrice) {
      const pa = rankFare(a);
      const pb = rankFare(b);
      if (pa !== pb) return pa - pb;
      const sa = a.stops ?? -1;
      const sb = b.stops ?? -1;
      if (sa !== sb && sa >= 0 && sb >= 0) return sa - sb;
    }
    return deterministicTie(a, b);
  }

  // "Best Value": primary key = displayed Wind Value (card stars) DESC.
  // Callers should pass stop-adjusted flightCost into calculateWindDealScore
  // so stars already reflect the penalty; tie-break also uses rankAdjustedFare.
  if (a.windValueSort !== b.windValueSort) {
    return b.windValueSort - a.windValueSort;
  }
  return windValueTieBreak(a, b);
}
