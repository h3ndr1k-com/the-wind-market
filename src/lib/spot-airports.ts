// Spot ↔ airport helpers for PR D: alternate airports, drive labels, and
// nearestAirport distance audits.

import { commercialHubFor } from "@/lib/airport-hubs";
import { airportCoordsFor } from "@/lib/airport-coords";
import { haversineDistance } from "@/lib/utils";
import type { KiteSpot } from "@/types";

/** Max drive distance we treat as a viable alternate / nearest airport. */
export const MAX_AIRPORT_DRIVE_KM = 150;

export function normalizeIata(code: string | null | undefined): string {
  return (code ?? "").trim().toUpperCase();
}

/** Unique commercial hubs for a spot: nearestAirport first, then altAirports. */
export function pricingAirportsForSpot(spot: KiteSpot): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  const push = (raw: string | undefined) => {
    const hub = commercialHubFor(normalizeIata(raw));
    if (!hub || !/^[A-Z]{3}$/.test(hub) || seen.has(hub)) return;
    seen.add(hub);
    out.push(hub);
  };
  push(spot.nearestAirport);
  for (const alt of spot.altAirports ?? []) push(alt);
  return out;
}

/**
 * Airports to price for a destination cluster. `primary` should be the same
 * commercial airport /deals already uses (representativeAirport). Alts from
 * every constituent are appended (deduped, hub-remapped).
 */
export function pricingAirportsForDestination(
  primary: string,
  spots: readonly KiteSpot[],
): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  const push = (raw: string | undefined) => {
    const hub = commercialHubFor(normalizeIata(raw));
    if (!hub || !/^[A-Z]{3}$/.test(hub) || seen.has(hub)) return;
    seen.add(hub);
    out.push(hub);
  };
  push(primary);
  for (const spot of spots) {
    for (const alt of spot.altAirports ?? []) push(alt);
  }
  return out;
}

/** Straight-line km from spot to a curated airport, or null if coords unknown. */
export function spotAirportDistanceKm(
  spot: Pick<KiteSpot, "lat" | "lon">,
  iata: string,
): number | null {
  const coords = airportCoordsFor(iata);
  if (!coords) return null;
  return haversineDistance(spot.lat, spot.lon, coords.lat, coords.lon);
}

/**
 * Label when the priced airport is not the spot's nearestAirport.
 * Example: "via BRI · 72 km drive"
 */
export function formatViaAirportLabel(
  airport: string,
  driveKm: number | null | undefined,
): string {
  const iata = normalizeIata(airport);
  if (driveKm == null || !Number.isFinite(driveKm)) {
    return `via ${iata}`;
  }
  return `via ${iata} · ${Math.round(driveKm)} km drive`;
}

export type AirportDistanceFlag =
  | {
      spotId: string;
      spotName: string;
      nearestAirport: string;
      kind: "too_far";
      distanceKm: number;
    }
  | {
      spotId: string;
      spotName: string;
      nearestAirport: string;
      kind: "coords_from_spot_means_only";
      distanceKm: null;
    };

/**
 * Flag spots whose nearestAirport is >150 km (curated coords) or whose
 * airport has no curated coords (distance would only come from spot means).
 */
export function flagDistantNearestAirports(
  spots: readonly KiteSpot[],
  maxKm: number = MAX_AIRPORT_DRIVE_KM,
): AirportDistanceFlag[] {
  const flags: AirportDistanceFlag[] = [];
  for (const spot of spots) {
    const iata = normalizeIata(spot.nearestAirport);
    if (!iata || !/^[A-Z]{3}$/.test(iata)) continue;
    const coords = airportCoordsFor(iata);
    if (!coords) {
      flags.push({
        spotId: spot.id,
        spotName: spot.name,
        nearestAirport: iata,
        kind: "coords_from_spot_means_only",
        distanceKm: null,
      });
      continue;
    }
    const km = haversineDistance(spot.lat, spot.lon, coords.lat, coords.lon);
    if (km > maxKm) {
      flags.push({
        spotId: spot.id,
        spotName: spot.name,
        nearestAirport: iata,
        kind: "too_far",
        distanceKm: Math.round(km),
      });
    }
  }
  return flags;
}

/** Pick the cheapest FlightPrice among a map keyed by airport IATA. */
export function pickCheapestAirportPrice<T extends { amount: string }>(
  byAirport: Map<string, T | null | undefined>,
): { airport: string; price: T } | null {
  let best: { airport: string; price: T } | null = null;
  for (const [airport, price] of byAirport) {
    if (!price) continue;
    const amount = parseFloat(price.amount);
    if (!Number.isFinite(amount) || amount <= 0) continue;
    if (!best || amount < parseFloat(best.price.amount)) {
      best = { airport, price };
    }
  }
  return best;
}
