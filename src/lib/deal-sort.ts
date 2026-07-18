export type DealSortMode = "windValue" | "windOnly" | "bestPrice";

export interface DealSortMetrics {
  id: string;
  name: string;
  ridePct: number;
  tripDays: number;
  price: number | null;
}

/** Predicted rideable daylight hours returned for every 100 currency units. */
export function rideableHoursPer100({
  ridePct,
  tripDays,
  price,
}: Pick<DealSortMetrics, "ridePct" | "tripDays" | "price">): number | null {
  if (price == null || !Number.isFinite(price) || price <= 0) return null;
  const safePct = Number.isFinite(ridePct) ? Math.max(0, Math.min(100, ridePct)) : 0;
  const safeDays = Number.isFinite(tripDays) ? Math.max(0, tripDays) : 0;
  const rideableHours = safeDays * 10 * (safePct / 100);
  return (rideableHours / price) * 100;
}

function deterministicTie(a: DealSortMetrics, b: DealSortMetrics): number {
  if (a.ridePct !== b.ridePct) return b.ridePct - a.ridePct;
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

  if (mode === "bestPrice") {
    const pa = a.price ?? Number.POSITIVE_INFINITY;
    const pb = b.price ?? Number.POSITIVE_INFINITY;
    if (pa !== pb) return pa - pb;
    return deterministicTie(a, b);
  }

  const va = rideableHoursPer100(a);
  const vb = rideableHoursPer100(b);
  if (va == null && vb != null) return 1;
  if (va != null && vb == null) return -1;
  if (va != null && vb != null && va !== vb) return vb - va;
  return deterministicTie(a, b);
}
