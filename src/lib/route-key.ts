// ISOMORPHIC, PURE. Every flight-price cache/result key in the app is built
// here. Three key spaces exist on purpose — they answer different questions —
// but each had drifted into hand-copied literal builders across four files,
// each carrying a "must stay byte-for-byte identical" comment. Now the
// invariant is structural.
//
//   l1RouteKey     — flight-api.ts's in-memory per-instance cache. Includes
//                    adults + currency (L1 caches the exact request shape).
//   cacheRouteKey  — the L2 (Supabase flight_price_cache) row key. Canonical:
//                    NO currency (rows are stored USD, converted at the API
//                    boundary). ALWAYS includes passenger count (`|P{n}`) so
//                    a 1-adult row cannot be served to a larger party. One-way
//                    marked "OW". Pre-v2 keys omitted `|P{n}` and are treated
//                    as a miss (they expire on the existing TTL).
//   clientRouteKey — the client result-map key (useFlightPricesBatch, the
//                    batch endpoint's response object). Includes adults +
//                    display currency; empty string for one-way.
//
// All three share the stops-tier suffix: bare = uncapped (null/undefined),
// NS = nonstop (0), CAP1/CAP2 = explicit cap.

export interface RouteKeyParts {
  origin: string;
  destination: string;
  depart: string;
  returnDate?: string | null;
  adults?: number;
  currency?: string;
  // Stops tier. null/undefined = uncapped (bare key); 0 = nonstop; 1/2 =
  // explicit stops cap.
  maxStops?: number | null;
}

export function clampAdults(adults: number | null | undefined): number {
  if (adults == null || !Number.isFinite(adults)) return 1;
  return Math.min(9, Math.max(1, Math.floor(adults)));
}

export function stopsSuffix(
  maxStops: number | null | undefined,
  sep: "|" | ":",
): string {
  if (maxStops === 0) return `${sep}NS`;
  if (maxStops === 1 || maxStops === 2) return `${sep}CAP${maxStops}`;
  return "";
}

export function adultsSuffix(adults: number | null | undefined): string {
  return `|P${clampAdults(adults)}`;
}

/** True when `key` is the versioned L2 format that encodes passenger count. */
export function cacheKeyHasPassengerCount(key: string): boolean {
  return /\|P\d+(?:\|(?:NS|CAP1|CAP2))?$/.test(key);
}

export function cacheKeyMeta(key: string): { adults: number; stopsSuffix: string } {
  const stops = key.match(/\|(NS|CAP1|CAP2)$/)?.[0] ?? "";
  const withoutStops = stops ? key.slice(0, -stops.length) : key;
  const adultsMatch = withoutStops.match(/\|P(\d+)$/);
  return {
    adults: adultsMatch ? clampAdults(parseInt(adultsMatch[1], 10)) : 1,
    stopsSuffix: stops,
  };
}

/**
 * Discovery/read compatibility: only versioned keys with the same passenger
 * count and stops tier. Legacy keys without `|P{n}` are never reused — they
 * were implicit 1-adult totals and must not be served to larger parties.
 */
export function cacheKeysCompatible(
  rowKey: string,
  requested: RouteKeyParts,
): boolean {
  if (!cacheKeyHasPassengerCount(rowKey)) return false;
  const meta = cacheKeyMeta(rowKey);
  return (
    meta.adults === clampAdults(requested.adults) &&
    meta.stopsSuffix === stopsSuffix(requested.maxStops, "|")
  );
}

export function l1RouteKey(
  origin: string,
  destination: string,
  depart: string,
  returnDate: string | undefined,
  adults: number,
  currency: string,
  maxStops?: number | null,
): string {
  return (
    [origin, destination, depart, returnDate ?? "OW", adults, currency]
      .join("|")
      .toUpperCase() + stopsSuffix(maxStops, "|")
  );
}

export function cacheRouteKey(r: RouteKeyParts): string {
  const base = [
    r.origin.toUpperCase(),
    r.destination.toUpperCase(),
    r.depart,
    r.returnDate ?? "OW",
  ].join("|");
  return base + adultsSuffix(r.adults) + stopsSuffix(r.maxStops, "|");
}

export function clientRouteKey(r: RouteKeyParts): string {
  const base = [
    r.origin.toUpperCase(),
    r.destination.toUpperCase(),
    r.depart,
    r.returnDate ?? "",
    r.adults ?? 1,
    (r.currency ?? "").toUpperCase(),
  ].join(":");
  return base + stopsSuffix(r.maxStops, ":");
}
