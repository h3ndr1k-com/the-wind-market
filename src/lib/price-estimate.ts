// Distance-calibrated round-trip fare estimate — the guaranteed last rung of
// the price fallback ladder (cache → Travelpayouts → Duffel → THIS). Never a
// bookable quote: it exists so a card can show "≈ $X" instead of a blank when
// no provider has the route. Estimates are never cached in flight tables,
// never logged to price history, and never feed deal detection.
//
// Calibrated 2026-07-20 against 1,232 weighted samples from the live
// flight_price_history + route_baselines tables (median USD fare per
// great-circle-distance band). Re-fit 2026-10-27: thin ≥2-stop / island /
// secondary-airport routes were ~1.5–2× the continental curve (YUL→SID,
// YUL→GDN). Prefer Travelpayouts / L2 month fares over this curve when a
// server path has one (see findTravelpayoutsQuote / resolveRouteTypical).

import { KITE_SPOTS } from "@/lib/spots-data";
import { getOriginRef } from "@/lib/origin-coords";
import { haversineDistance } from "@/lib/utils";

// [km, medianRoundTripUsd] anchors; linear interpolation between, linear
// extrapolation past the last anchor at the tail slope.
// Mid/long-haul anchors nudged up vs the 2026-07 fit so the base curve is
// less optimistic before island/secondary multipliers apply.
const FARE_ANCHORS: ReadonlyArray<readonly [number, number]> = [
  [0, 250],
  [750, 430],
  [2250, 560],
  [4500, 880],
  [7500, 1320],
  [11000, 1850],
];
const TAIL_USD_PER_KM = 0.16;

// Calibration data is round-trip fares. One-way isn't half — carriers price
// one-ways at a premium on most leisure routes.
// ponytail: flat factor, uncalibrated (no one-way rows in the dataset yet);
// re-fit from flight_price_history WHERE return_date IS NULL once it has volume.
const ONE_WAY_FACTOR = 0.6;

/** Island / archipelago leisure routes — thin inventory, typically 1–2 stops. */
export const ISLAND_ROUTE_MULTIPLIER = 1.8;
/** Secondary / regional commercial airports (not a primary international hub). */
export const SECONDARY_AIRPORT_MULTIPLIER = 1.32;
/** When the caller knows the cached quote needs ≥2 stops. */
export const MULTI_STOP_ROUTE_MULTIPLIER = 1.35;

// Small-island / archipelago countries whose kite airports need the island
// premium. Mirrors destinations.ts SMALL_ISLAND_COUNTRIES (kept local so this
// module stays free of that import cycle).
const ISLAND_COUNTRIES: ReadonlySet<string> = new Set(
  [
    "Anguilla",
    "Antigua and Barbuda",
    "Aruba",
    "Bahamas",
    "Barbados",
    "Bonaire",
    "British Virgin Islands",
    "Cape Verde",
    "Cabo Verde",
    "Cayman Islands",
    "Cocos (Keeling) Islands",
    "Comoros",
    "Curaçao",
    "Curacao",
    "Dominica",
    "Fiji",
    "French Polynesia",
    "Grenada",
    "Guadeloupe",
    "Jamaica",
    "Maldives",
    "Malta",
    "Martinique",
    "Mauritius",
    "Mayotte",
    "Montserrat",
    "New Caledonia",
    "Réunion",
    "Reunion",
    "Saint Kitts and Nevis",
    "Saint Lucia",
    "Saint Martin",
    "Saint Vincent and the Grenadines",
    "Seychelles",
    "Sint Maarten",
    "Trinidad and Tobago",
    "Turks and Caicos",
    "Vanuatu",
  ].map((c) => c.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase()),
);

// Primary international hubs — leisure fares to these track the base curve.
// Dest airports NOT in this set (and not island) get the secondary multiplier
// when the origin is a major hub (transatlantic / long-haul thin routes).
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

let islandAirports: Set<string> | null = null;
function islandAirportSet(): Set<string> {
  if (islandAirports) return islandAirports;
  const set = new Set<string>();
  for (const spot of KITE_SPOTS) {
    if (!spot.nearestAirport || !spot.country) continue;
    const country = spot.country
      .normalize("NFD")
      .replace(/\p{M}/gu, "")
      .toLowerCase();
    if (ISLAND_COUNTRIES.has(country)) {
      set.add(spot.nearestAirport.toUpperCase());
    }
  }
  // Curated island kite airports that may sit under a mainland-labelled country
  // in spots data, or whose country string drifts.
  for (const code of [
    "SID", "BVC", "VXE", "RAI", // Cape Verde
    "AUA", "BON", "CUR", "SXM", "SVD", "UNI", "GND", "BGI", "ANU", "SKB",
    "EIS", "AXA", "PTP", "FDF", "SJU", "STT", "STX", "PLS", "GCM", "NAS",
    "MLE", "GAN", "MRU", "RUN", "SEZ", "VLI", "NAN", "PPT", "BOB",
  ]) {
    set.add(code);
  }
  islandAirports = set;
  return set;
}

export function isIslandAirport(iata: string): boolean {
  return islandAirportSet().has(iata.toUpperCase());
}

export function isSecondaryAirport(iata: string): boolean {
  const code = iata.toUpperCase();
  if (PRIMARY_HUBS.has(code)) return false;
  if (isIslandAirport(code)) return false; // island multiplier wins alone
  return true;
}

/**
 * Complexity multiplier applied after the base distance curve.
 * Takes the max of applicable factors (not the product) so island × 2-stop
 * does not overshoot real fares.
 */
export function routeEstimateMultiplier(
  originIata: string,
  destIata: string,
  opts: { typicalStops?: number | null } = {},
): number {
  const dest = destIata.toUpperCase();
  const origin = originIata.toUpperCase();
  let mult = 1;
  if (isIslandAirport(dest) || isIslandAirport(origin)) {
    mult = Math.max(mult, ISLAND_ROUTE_MULTIPLIER);
  } else if (isSecondaryAirport(dest) && PRIMARY_HUBS.has(origin)) {
    // Long-haul into a secondary airport (YUL→GDN): thin 1–2 stop inventory.
    mult = Math.max(mult, SECONDARY_AIRPORT_MULTIPLIER);
  }
  if (opts.typicalStops != null && opts.typicalStops >= 2) {
    mult = Math.max(mult, MULTI_STOP_ROUTE_MULTIPLIER);
  }
  return mult;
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
 * Applies an island / secondary / ≥2-stop multiplier on top of the distance
 * curve. Callers with a Travelpayouts or L2 month fare should prefer that
 * over this model.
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
