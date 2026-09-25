// src/lib/origin-coords.ts
// IATA → coordinates for ORIGIN airports (the user's home airport). The deal
// engine needs origin lat/lon to compute the great-circle distance signal in
// selectCandidates. airports.ts carries no coordinates and utils.AIRPORTS only
// holds ~40 global hubs (and is missing common North-American origins like
// YUL), so this is the canonical origin-coords table. Covers the configured
// warm origins + common NA/EU home airports; falls back to the utils hub set.

import { OriginRef } from "@/lib/scoring";
import { findGeolocationAirportByCode, findNearestAirport } from "@/lib/utils";

// Hand-curated origin coordinates (airport reference points).
const ORIGIN_COORDS: Record<string, { lat: number; lon: number }> = {
  // Canada
  YUL: { lat: 45.4706, lon: -73.7408 }, // Montréal — the deal engine's canonical origin
  YYZ: { lat: 43.6777, lon: -79.6248 },
  YVR: { lat: 49.1967, lon: -123.1815 },
  YYC: { lat: 51.1315, lon: -114.0106 },
  YOW: { lat: 45.3225, lon: -75.6692 },
  YHZ: { lat: 44.8808, lon: -63.5086 },
  // USA
  JFK: { lat: 40.6413, lon: -73.7781 },
  EWR: { lat: 40.6895, lon: -74.1745 },
  LGA: { lat: 40.7769, lon: -73.874 },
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
  // Europe
  AMS: { lat: 52.3086, lon: 4.7639 },
  LHR: { lat: 51.47, lon: -0.4543 },
  CDG: { lat: 49.0097, lon: 2.5479 },
  FRA: { lat: 50.0333, lon: 8.5706 },
  BER: { lat: 52.3667, lon: 13.5033 },
  MUC: { lat: 48.3538, lon: 11.7861 },
  DUB: { lat: 53.4213, lon: -6.2701 },
  VIE: { lat: 48.1103, lon: 16.5697 },
  ZRH: { lat: 47.4582, lon: 8.5555 },
  CPH: { lat: 55.618, lon: 12.6508 },
  MAD: { lat: 40.4983, lon: -3.5676 },
  BCN: { lat: 41.2971, lon: 2.0785 },
  LIS: { lat: 38.7756, lon: -9.1354 },
  FCO: { lat: 41.8003, lon: 12.2389 },
};

/** Resolve an origin airport IATA to an OriginRef, or null if unknown. */
export function getOriginRef(iata: string | null | undefined): OriginRef | null {
  if (!iata) return null;
  const code = iata.toUpperCase();
  const hit = ORIGIN_COORDS[code];
  if (hit) return { iata: code, lat: hit.lat, lon: hit.lon };
  const geo = findGeolocationAirportByCode(code);
  if (geo) return { iata: geo.code, lat: geo.lat, lon: geo.lon };
  return null;
}

/** Coordinates → nearest known origin (for geolocated visitors). */
export function originRefFromCoords(lat: number, lon: number): OriginRef {
  const near = findNearestAirport(lat, lon);
  return { iata: near.code, lat: near.lat, lon: near.lon };
}
