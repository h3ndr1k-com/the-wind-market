// Distance-calibrated round-trip fare estimate — the guaranteed last rung of
// the price fallback ladder (cache → Travelpayouts → Duffel → THIS). Never a
// bookable quote: it exists so a card can show "≈ $X" instead of a blank when
// no provider has the route. Estimates are never cached in flight tables,
// never logged to price history, and never feed deal detection.
//
// Re-fit 2026-11-13 against per-route median round-trip fares from
// flight_price_history (11,720 quotes, 467 routes with ≥4 samples, 9 origins).
// The previous curve plus its island (×1.8) and secondary (×1.32) premiums
// ran a median 61% above real fares (island routes 2.2×); only 24% of routes
// landed within ±30%. Findings that shape this version:
//   - Fares grow far more slowly with distance on long haul than assumed.
//   - Island and secondary airports carry no premium as a class once the
//     curve is right. Individual thin routes do (YUL→SID is ~2× the curve)
//     but others on the same island are below it, so no class multiplier.
//   - Primary international hubs are the outlier: ~22% cheaper than the
//     curve. The premiums were also gated on the ORIGIN being a hub, which
//     made YYC→POP and YUL→POP differ for no fare-related reason.
// In-sample result: median estimate/real 1.00, 66% of routes within ±30%.
// Prefer Travelpayouts / L2 month fares over this curve when a server path
// has one (see findTravelpayoutsQuote / resolveRouteTypical).

import { KITE_SPOTS } from "@/lib/spots-data";
import { getOriginRef } from "@/lib/origin-coords";
import { haversineDistance } from "@/lib/utils";

// [km, medianRoundTripUsd] anchors for a non-hub leisure destination; linear
// interpolation between, linear extrapolation past the last anchor.
const FARE_ANCHORS: ReadonlyArray<readonly [number, number]> = [
  [0, 230],
  [1000, 340],
  [2000, 450],
  [3000, 580],
  [4500, 730],
  [6000, 930],
  [7500, 1050],
  [9500, 1330],
  [11500, 1500],
];
const TAIL_USD_PER_KM = 0.04;

// Calibration data is round-trip fares. One-way isn't half — carriers price
// one-ways at a premium on most leisure routes.
// ponytail: flat factor, uncalibrated (no one-way rows in the dataset yet);
// re-fit from flight_price_history WHERE return_date IS NULL once it has volume.
const ONE_WAY_FACTOR = 0.6;

/** Destination is a primary international hub: dense, competitive inventory. */
export const PRIMARY_HUB_MULTIPLIER = 0.78;
/** When the caller knows the cached quote needs ≥2 stops. Not data-fitted. */
export const MULTI_STOP_ROUTE_MULTIPLIER = 1.35;

// Primary international hubs — leisure fares INTO these run below the curve.
const PRIMARY_HUBS: ReadonlySet<string> = new Set([
  "AMS", "ATH", "ATL", "AUH", "BCN", "BER", "BKK", "BNE", "BOG", "BOM",
  "BOS", "BRU", "BUD", "CAI", "CAN", "CDG", "CGK", "CLT", "CPH", "CTU",
  "DEL", "DEN", "DFW", "DOH", "DTW", "DUB", "DUS", "DXB", "EWR", "FCO",
  "FRA", "GIG", "GRU", "HEL", "HKG", "HNL", "IAD", "IAH", "ICN", "IST",
  "JFK", "JNB", "KIX", "KUL", "LAS", "LAX", "LGA", "LGW", "LHR", "LIM",
  "LIS", "MAD", "MAN", "MEL", "MEX", "MIA", "MUC", "MXP", "NRT", "ORD",
  "ORY", "OSL", "PEK", "PHL", "PHX", "PMI", "PRG", "PVG", "RUH", "SEA",
  "SFO", "SIN", "SLC", "STN", "SVO", "SYD", "SZX", "TLV", "TPE", "TXL",
  "VIE", "WAW", "YUL", "YVR", "YYZ", "ZRH",
]);

export function isPrimaryHub(iata: string): boolean {
  return PRIMARY_HUBS.has(iata.toUpperCase());
}

/**
 * Multiplier applied after the base distance curve. Depends only on the
 * destination (and known stop count), never on the origin, so the same
 * destination is modeled consistently from every departure airport.
 */
export function routeEstimateMultiplier(
  _originIata: string,
  destIata: string,
  opts: { typicalStops?: number | null } = {},
): number {
  if (opts.typicalStops != null && opts.typicalStops >= 2) {
    return MULTI_STOP_ROUTE_MULTIPLIER;
  }
  return isPrimaryHub(destIata) ? PRIMARY_HUB_MULTIPLIER : 1;
}

// Dest airports carry no coords table; every catalog airport is adjacent to
// its spots, so the mean spot position per nearestAirport is the airport proxy.
let airportCoords: Map<string, { lat: number; lon: number }> | null = null;
function coordsForIata(iata: string): { lat: number; lon: number } | null {
  const code = iata.toUpperCase();
  const origin = getOriginRef(code);
  if (origin) return { lat: origin.lat, lon: origin.lon };
  if (!airportCoords) {
    const acc = new Map<string, { lat: number; lon: number; n: number }>();
    for (const spot of KITE_SPOTS) {
      if (!spot.nearestAirport) continue;
      const a = acc.get(spot.nearestAirport) ?? { lat: 0, lon: 0, n: 0 };
      a.lat += spot.lat;
      a.lon += spot.lon;
      a.n++;
      acc.set(spot.nearestAirport, a);
    }
    airportCoords = new Map(
      [...acc].map(([k, a]) => [k, { lat: a.lat / a.n, lon: a.lon / a.n }]),
    );
  }
  return airportCoords.get(code) ?? null;
}

export function estimateFareForDistanceUsd(distanceKm: number): number {
  const anchors = FARE_ANCHORS;
  const last = anchors[anchors.length - 1];
  if (distanceKm >= last[0]) {
    return Math.round((last[1] + (distanceKm - last[0]) * TAIL_USD_PER_KM) / 10) * 10;
  }
  for (let i = 1; i < anchors.length; i++) {
    const [km1, usd1] = anchors[i];
    if (distanceKm <= km1) {
      const [km0, usd0] = anchors[i - 1];
      const t = (distanceKm - km0) / (km1 - km0);
      return Math.round((usd0 + t * (usd1 - usd0)) / 10) * 10;
    }
  }
  return Math.round(anchors[0][1] / 10) * 10;
}

/**
 * Modeled USD fare for a route (round-trip by default), or null when either
 * airport's coordinates are unknown (or origin === dest). Always resolves for
 * catalog destinations + known origins, which is what makes it the guaranteed
 * floor of the pricing fallback ladder.
 *
 * Applies the primary-hub discount or the ≥2-stop premium on top of the
 * distance curve. Callers with a Travelpayouts or L2 month fare should prefer
 * that over this model.
 */
export function estimateRouteFareUsd(
  originIata: string,
  destIata: string,
  opts: { oneWay?: boolean; typicalStops?: number | null } = {},
): number | null {
  const o = originIata.toUpperCase();
  const d = destIata.toUpperCase();
  if (o === d) return null;
  const from = coordsForIata(o);
  const to = coordsForIata(d);
  if (!from || !to) return null;
  const base = estimateFareForDistanceUsd(
    haversineDistance(from.lat, from.lon, to.lat, to.lon),
  );
  const mult = routeEstimateMultiplier(o, d, {
    typicalStops: opts.typicalStops,
  });
  const roundTrip = Math.round((base * mult) / 10) * 10;
  return opts.oneWay ? Math.round((roundTrip * ONE_WAY_FACTOR) / 10) * 10 : roundTrip;
}
