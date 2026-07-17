// src/lib/route-key.ts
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
//                    boundary) and no adults; one-way marked "OW".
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

export function stopsSuffix(
  maxStops: number | null | undefined,
  sep: "|" | ":",
): string {
  if (maxStops === 0) return `${sep}NS`;
  if (maxStops === 1 || maxStops === 2) return `${sep}CAP${maxStops}`;
  return "";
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
  return base + stopsSuffix(r.maxStops, "|");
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
