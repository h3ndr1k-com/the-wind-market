// Distance-calibrated round-trip fare estimate — the guaranteed last rung of
// the price fallback ladder (cache → Travelpayouts → Duffel → THIS). Never a
// bookable quote: it exists so a card can show "≈ $X" instead of a blank when
// no provider has the route. Estimates are never cached in flight tables,
// never logged to price history, and never feed deal detection.
//
// Calibrated 2026-07-20 against 1,232 weighted samples from the live
// flight_price_history + route_baselines tables (median USD fare per
// great-circle-distance band). Re-fit: scratchpad/calibrate-fares.mjs against
// a fresh SQL pull of both tables.
// ponytail: single global distance curve — no region/season terms until the
// estimate visibly misleads (then add per-region multipliers from the same data).

import { KITE_SPOTS } from "@/lib/spots-data";
import { getOriginRef } from "@/lib/origin-coords";
import { haversineDistance } from "@/lib/utils";

// [km, medianRoundTripUsd] anchors; linear interpolation between, linear
// extrapolation past the last anchor at the tail slope.
const FARE_ANCHORS: ReadonlyArray<readonly [number, number]> = [
  [0, 250],
  [750, 418],
  [2250, 520],
  [4500, 809],
  [7500, 1198],
  [11000, 1721],
];
const TAIL_USD_PER_KM = 0.15;

// Calibration data is round-trip fares. One-way isn't half — carriers price
// one-ways at a premium on most leisure routes.
// ponytail: flat factor, uncalibrated (no one-way rows in the dataset yet);
// re-fit from flight_price_history WHERE return_date IS NULL once it has volume.
const ONE_WAY_FACTOR = 0.6;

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
 */
export function estimateRouteFareUsd(
  originIata: string,
  destIata: string,
  opts: { oneWay?: boolean } = {},
): number | null {
  const o = originIata.toUpperCase();
  const d = destIata.toUpperCase();
  if (o === d) return null;
  const from = coordsForIata(o);
  const to = coordsForIata(d);
  if (!from || !to) return null;
  const roundTrip = estimateFareForDistanceUsd(
    haversineDistance(from.lat, from.lon, to.lat, to.lon),
  );
  return opts.oneWay ? Math.round((roundTrip * ONE_WAY_FACTOR) / 10) * 10 : roundTrip;
}
