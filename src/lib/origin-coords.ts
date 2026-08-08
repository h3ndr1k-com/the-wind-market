// src/lib/origin-coords.ts
// IATA → coordinates for ORIGIN airports (the user's home airport). The deal
// engine needs origin lat/lon to compute the great-circle distance signal in
// selectCandidates.
//
// Canonical source is airports.generated.json (via getAirportByIata). A small
// hand-curated fallback remains for the rare case an origin is set before the
// generated table knows about it.

import { getAirportByIata, findNearestAirport } from "@/lib/airports";
import { OriginRef } from "@/lib/scoring";

// Hand-curated fallback coords (airport reference points). Prefer generated.
const ORIGIN_COORDS: Record<string, { lat: number; lon: number }> = {
  YUL: { lat: 45.4706, lon: -73.7408 },
  YYZ: { lat: 43.6777, lon: -79.6248 },
  YVR: { lat: 49.1967, lon: -123.1815 },
  YYC: { lat: 51.1315, lon: -114.0106 },
  YOW: { lat: 45.3225, lon: -75.6692 },
  YHZ: { lat: 44.8808, lon: -63.5086 },
  YQB: { lat: 46.7911, lon: -71.3933 },
  YWG: { lat: 49.9100, lon: -97.2397 },
  JFK: { lat: 40.6413, lon: -73.7781 },
  EWR: { lat: 40.6895, lon: -74.1745 },
  BOS: { lat: 42.3656, lon: -71.0096 },
  MIA: { lat: 25.7959, lon: -80.287 },
  FLL: { lat: 26.0742, lon: -80.1506 },
  LAX: { lat: 33.9425, lon: -118.4081 },
  SFO: { lat: 37.6213, lon: -122.379 },
  ORD: { lat: 41.9742, lon: -87.9073 },
  ATL: { lat: 33.6407, lon: -84.4277 },
  DFW: { lat: 32.8998, lon: -97.0403 },
  SEA: { lat: 47.4502, lon: -122.3088 },
  PHX: { lat: 33.4373, lon: -112.0078 },
  AMS: { lat: 52.3086, lon: 4.7639 },
  LHR: { lat: 51.47, lon: -0.4543 },
  CDG: { lat: 49.0097, lon: 2.5479 },
  FRA: { lat: 50.0333, lon: 8.5706 },
  MAD: { lat: 40.4983, lon: -3.5676 },
  BCN: { lat: 41.2971, lon: 2.0785 },
  LIS: { lat: 38.7756, lon: -9.1354 },
  FCO: { lat: 41.8003, lon: 12.2389 },
};

/** Resolve an origin airport IATA to an OriginRef, or null if unknown. */
export function getOriginRef(iata: string | null | undefined): OriginRef | null {
  if (!iata) return null;
  const code = iata.toUpperCase();
  const fromCatalog = getAirportByIata(code);
  if (
    fromCatalog &&
    typeof fromCatalog.lat === "number" &&
    typeof fromCatalog.lon === "number"
  ) {
    return { iata: code, lat: fromCatalog.lat, lon: fromCatalog.lon };
  }
  const hit = ORIGIN_COORDS[code];
  if (hit) return { iata: code, lat: hit.lat, lon: hit.lon };
  return null;
}

/** Coordinates → nearest known origin (for geolocated visitors). */
export function originRefFromCoords(lat: number, lon: number): OriginRef {
  const near = findNearestAirport(lat, lon);
  return { iata: near.iata, lat: near.lat, lon: near.lon };
}
