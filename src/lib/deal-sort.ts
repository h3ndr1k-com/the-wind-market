export type DealSortMode = "windValue" | "windOnly" | "bestPrice";

export interface DealSortMetrics {
  id: string;
  name: string;
  ridePct: number;
  // Wind Value sort score = wind quality (dominant) boosted when the fare beats
  // this destination's OWN typical price — from calculateWindDealScore().sortValue.
  // Higher is better. Before a fare resolves it collapses to pure wind quality,
  // so the default order is wind-led until prices land.
  windValueSort: number;
  // Discount off this route's own 90-day typical fare, in percent. 0 when the
  // typical is unknown or the current fare isn't below it. Drives "Best Deals".
  discountPct: number;
  // Absolute current fare — used ONLY for deterministic tie-breaking, never as a
  // primary ranking key (a cheap mediocre spot must not outrank windy Aruba).
  price: number | null;
  // Origin-distance tie-break (higher = closer). Omitted when origin unknown.
  proximityScore?: number;
}

/**
 * Predicted rideable daylight hours per 100 currency units — retained for the
 * /api/destinations response (`valueHoursPer100`). No longer a /deals ranking
 * key: the deals list ranks on wind-value + deal, not wind ÷ absolute price.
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

export function compareDealMetrics(
  mode: DealSortMode,
  a: DealSortMetrics,
  b: DealSortMetrics,
): number {
  if (mode === "windOnly") return deterministicTie(a, b);

  // Price-dependent modes must compare like with like. An unresolved route
  // previously kept its full wind-only score while a quoted route was blended
  // with affordability, so unavailable Cocos/Socotra cards jumped above
  // equally windy destinations with real bookable fares.
  const aHasPrice = a.price != null && Number.isFinite(a.price) && a.price > 0;
  const bHasPrice = b.price != null && Number.isFinite(b.price) && b.price > 0;
  if (aHasPrice !== bHasPrice) return aHasPrice ? -1 : 1;

  if (mode === "bestPrice") {
    // "Best Deals": biggest discount off the route's OWN typical fare first —
    // the spots that are unusually cheap right now, not the cheapest absolute
    // fares. Spots with no known discount (0) sink below any real deal, then
    // fall back to wind-value order.
    if (a.discountPct !== b.discountPct) return b.discountPct - a.discountPct;
    if (a.windValueSort !== b.windValueSort) return b.windValueSort - a.windValueSort;
    return deterministicTie(a, b);
  }

  // "Best Value" (default): wind quality with a deal-vs-typical boost.
  if (a.windValueSort !== b.windValueSort) return b.windValueSort - a.windValueSort;
  return deterministicTie(a, b);
}
