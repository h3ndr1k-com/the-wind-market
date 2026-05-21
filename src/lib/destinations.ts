import type { KiteSpot, CompassDirection, RankedSpot } from "@/types";
import { KITE_SPOTS } from "./spots-data";

export interface Destination {
  id: string;
  spots: KiteSpot[];
  primaryAirport: string;
  centroid: { lat: number; lon: number };
  country: string;
}

// Destination-level ranked view-model used by /deals once aggregation lands.
// `best` is the constituent RankedSpot with the highest windScore — drives the
// card's wind/Wind Value numbers. All constituents stay on `spots` so the card
// can show "+N spots" and expand to list names. `hasTransfer` short-circuits
// the transfer-badge check in the card.
export interface RankedDestination {
  destination: Destination;
  best: RankedSpot;
  spots: RankedSpot[];
  hasTransfer: boolean;
  spotCount: number;
}

const COMPASS_BUCKETS: CompassDirection[] = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"];

export function degreesToCompass(deg: number): CompassDirection {
  const normalized = (((deg % 360) + 360) % 360 + 22.5) % 360;
  return COMPASS_BUCKETS[Math.floor(normalized / 45)];
}

function mostCommon<T>(values: readonly T[]): T {
  const counts = new Map<T, number>();
  for (const v of values) counts.set(v, (counts.get(v) ?? 0) + 1);
  let bestValue = values[0];
  let bestCount = -1;
  for (const [v, c] of counts) {
    if (c > bestCount) {
      bestCount = c;
      bestValue = v;
    }
  }
  return bestValue;
}

function buildFromSpots(spots: readonly KiteSpot[]): Destination[] {
  const grouped = new Map<string, KiteSpot[]>();
  for (const spot of spots) {
    if (!spot.destinationId) continue;
    const list = grouped.get(spot.destinationId);
    if (list) list.push(spot);
    else grouped.set(spot.destinationId, [spot]);
  }

  const destinations: Destination[] = [];
  for (const [id, constituent] of grouped) {
    const latSum = constituent.reduce((acc, s) => acc + s.lat, 0);
    const lonSum = constituent.reduce((acc, s) => acc + s.lon, 0);
    destinations.push({
      id,
      spots: constituent,
      primaryAirport: constituent[0].nearestAirport,
      centroid: { lat: latSum / constituent.length, lon: lonSum / constituent.length },
      country: mostCommon(constituent.map((s) => s.country)),
    });
  }
  return destinations;
}

let cachedDefault: Destination[] | null = null;
let cachedDefaultBySpot: Map<string, Destination> | null = null;
let cachedSkipWarned = false;

function defaultDestinations(): Destination[] {
  if (cachedDefault) return cachedDefault;
  cachedDefault = buildFromSpots(KITE_SPOTS);
  cachedDefaultBySpot = new Map();
  for (const dest of cachedDefault) {
    for (const spot of dest.spots) cachedDefaultBySpot.set(spot.id, dest);
  }
  if (!cachedSkipWarned) {
    const skipped = KITE_SPOTS.filter((s) => !s.destinationId);
    if (skipped.length > 0) {
      console.warn(
        `[destinations] ${skipped.length} spot(s) skipped (missing destinationId): ${skipped
          .map((s) => s.id)
          .join(", ")}`,
      );
    }
    cachedSkipWarned = true;
  }
  return cachedDefault;
}

export function buildDestinations(spots?: readonly KiteSpot[]): Destination[] {
  if (!spots || spots === KITE_SPOTS) return defaultDestinations();
  return buildFromSpots(spots);
}

export function destinationForSpot(spotId: string): Destination | null {
  defaultDestinations();
  return cachedDefaultBySpot?.get(spotId) ?? null;
}

export function bestSpotForCurrentWind(
  dest: Destination,
  windDirDeg: number,
): KiteSpot | null {
  const direction = degreesToCompass(windDirDeg);
  for (const spot of dest.spots) {
    if (spot.usableDirections?.includes(direction)) return spot;
  }
  return null;
}

export function bestWindAcrossSpots<T>(
  dest: Destination,
  metric: (spot: KiteSpot) => T | null | undefined,
  compare: (a: T, b: T) => number = (a, b) => (a as number) - (b as number) > 0 ? -1 : 1,
): { spot: KiteSpot; value: T } | null {
  let best: { spot: KiteSpot; value: T } | null = null;
  for (const spot of dest.spots) {
    const value = metric(spot);
    if (value === null || value === undefined) continue;
    if (best === null || compare(value, best.value) < 0) {
      best = { spot, value };
    }
  }
  return best;
}

// Per-spot summary helper — used by both the destination-level transferSummary
// and the SpotDealCard / SpotDetail render paths so all three surfaces agree.
export function formatTransferLabel(transfer: NonNullable<KiteSpot["transfer"]>): string {
  const h = transfer.approxDurationHours;
  if (h < 1) {
    const mins = Math.round(h * 60 / 5) * 5; // round to nearest 5 minutes
    return `+${mins}min ${transfer.mode}`;
  }
  const rounded = Math.round(h * 2) / 2; // round to nearest 0.5h
  const label = rounded % 1 === 0 ? `${rounded.toFixed(0)}h` : `${rounded.toFixed(1)}h`;
  return `+${label} ${transfer.mode}`;
}

export function transferSummary(dest: Destination): string {
  for (const spot of dest.spots) {
    if (spot.transfer) {
      return formatTransferLabel(spot.transfer);
    }
  }
  return "Direct";
}

// Canonical commercial airport for the destination. Phase 03.2 patched all
// indirect spots so their nearestAirport now points at the commercial hub,
// meaning the most-common nearestAirport across constituents IS the
// destination's commercial entry point. Tie-break by alphabetical order so
// the choice is deterministic across builds.
export function representativeAirport(dest: Destination): string {
  if (dest.spots.length === 0) return dest.primaryAirport;
  const counts = new Map<string, number>();
  for (const spot of dest.spots) {
    const iata = spot.nearestAirport;
    if (!iata) continue;
    counts.set(iata, (counts.get(iata) ?? 0) + 1);
  }
  if (counts.size === 0) return dest.primaryAirport;
  let bestIata = dest.primaryAirport;
  let bestCount = -1;
  for (const [iata, count] of counts) {
    if (count > bestCount || (count === bestCount && iata < bestIata)) {
      bestIata = iata;
      bestCount = count;
    }
  }
  return bestIata;
}

// Group a list of RankedSpots by destinationId, returning one RankedDestination
// per cluster with `best` set to the constituent with the highest windScore.
// Spots without a destinationId are dropped (they're rare pre-clustering edge
// cases — callers can render those as degenerate single-spot destinations
// downstream if needed). `spots` is sorted by windScore desc so the card can
// list constituents in best-first order when the user expands the +N pill.
export function aggregateSpotsByDestination(
  spots: readonly RankedSpot[],
): RankedDestination[] {
  const grouped = new Map<string, RankedSpot[]>();
  for (const ranked of spots) {
    const destId = ranked.spot.destinationId;
    if (!destId) continue;
    const list = grouped.get(destId);
    if (list) list.push(ranked);
    else grouped.set(destId, [ranked]);
  }

  const destLookup = new Map(defaultDestinations().map((d) => [d.id, d]));

  const result: RankedDestination[] = [];
  for (const [destId, members] of grouped) {
    const destination = destLookup.get(destId);
    if (!destination) continue; // spot's destinationId references a destination not in the registry
    const sorted = [...members].sort((a, b) => b.windScore - a.windScore);
    const best = sorted[0];
    const hasTransfer = sorted.some((r) => r.spot.transfer != null);
    result.push({
      destination,
      best,
      spots: sorted,
      hasTransfer,
      spotCount: sorted.length,
    });
  }
  return result;
}
