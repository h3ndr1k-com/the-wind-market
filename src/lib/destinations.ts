import type { KiteSpot, CompassDirection, RankedSpot } from "@/types";
import { KITE_SPOTS } from "./spots-data";
import { SPOT_DIRECTIONS } from "./spot-directions";
import { commercialHubFor } from "./airport-hubs";
import { regionForCountry } from "./regions";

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
  // Generated spot imports can contain a legacy duplicate without a
  // destinationId even though another spot from the same location already
  // has the correct cluster. Reuse that unambiguous location mapping instead
  // of silently dropping the spot from worldwide search results.
  const idsByLocation = new Map<string, Set<string>>();
  for (const spot of spots) {
    if (!spot.destinationId || !spot.locationSlug) continue;
    const ids = idsByLocation.get(spot.locationSlug) ?? new Set<string>();
    ids.add(spot.destinationId);
    idsByLocation.set(spot.locationSlug, ids);
  }

  const grouped = new Map<string, KiteSpot[]>();
  for (const spot of spots) {
    const locationIds = spot.locationSlug ? idsByLocation.get(spot.locationSlug) : undefined;
    const inferredId = locationIds?.size === 1 ? [...locationIds][0] : undefined;
    const destinationId = spot.destinationId ?? inferredId;
    if (!destinationId) continue;
    const list = grouped.get(destinationId);
    if (list) list.push(spot);
    else grouped.set(destinationId, [spot]);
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

type DefaultCache = { destinations: Destination[]; bySpot: Map<string, Destination> };
let defaultCache: DefaultCache | null = null;
let skipWarned = false;

function getDefaultCache(): DefaultCache {
  if (defaultCache) return defaultCache;
  const destinations = buildFromSpots(KITE_SPOTS);
  const bySpot = new Map<string, Destination>();
  for (const dest of destinations) {
    for (const spot of dest.spots) bySpot.set(spot.id, dest);
  }
  defaultCache = { destinations, bySpot };
  if (!skipWarned) {
    const includedIds = new Set(
      destinations.flatMap((destination) => destination.spots.map((spot) => spot.id)),
    );
    const skipped = KITE_SPOTS.filter((spot) => !includedIds.has(spot.id));
    if (skipped.length > 0) {
      console.warn(
        `[destinations] ${skipped.length} spot(s) skipped (missing destinationId): ${skipped
          .map((s) => s.id)
          .join(", ")}`,
      );
    }
    skipWarned = true;
  }
  return defaultCache;
}

export function buildDestinations(spots?: readonly KiteSpot[]): Destination[] {
  if (!spots || spots === KITE_SPOTS) return getDefaultCache().destinations;
  return buildFromSpots(spots);
}

export function destinationForSpot(spotId: string): Destination | null {
  return getDefaultCache().bySpot.get(spotId) ?? null;
}

/**
 * Related spots for internal linking on the spot detail page. Prioritises
 * proximity a kitesurfer would actually consider: same destination cluster
 * first, then same country, then same region. Excludes the spot itself,
 * dedupes, and caps at `limit`. Pure data (no forecast) so it renders
 * server-side as crawlable internal links.
 */
export function relatedSpots(spot: KiteSpot, limit = 6): KiteSpot[] {
  const seen = new Set<string>([spot.id]);
  const out: KiteSpot[] = [];

  const push = (candidates: readonly KiteSpot[]) => {
    for (const s of candidates) {
      if (out.length >= limit) return;
      if (seen.has(s.id)) continue;
      seen.add(s.id);
      out.push(s);
    }
  };

  const dest = destinationForSpot(spot.id);
  if (dest) push(dest.spots);

  if (out.length < limit) {
    push(KITE_SPOTS.filter((s) => s.country === spot.country));
  }

  if (out.length < limit) {
    const region = regionForCountry(spot.country);
    if (region) {
      push(KITE_SPOTS.filter((s) => regionForCountry(s.country) === region));
    }
  }

  return out;
}

/**
 * Merged direction data for a spot: SPOT_DIRECTIONS (OSM-derived, ~98% of
 * spots) first, falls back to the KiteSpot type field if anything ever lands
 * there directly. Returns null when no source has data for this spot.
 *
 * Single source of truth for "does this spot have direction data?" — used by
 * the recommender, the detail-page sub-cards, and `bestSpotForCurrentWind`.
 * Prevents the recurring bug of components reading `spot.usableDirections`
 * directly (always empty on the type field) and rendering "data coming soon"
 * even though the OSM scrape data is right there in SPOT_DIRECTIONS.
 */
export function spotDirectionData(
  spot: KiteSpot,
): { usableDirections: readonly CompassDirection[]; shoreNormalDeg: number | undefined } | null {
  const osm = SPOT_DIRECTIONS[spot.id];
  const usable = osm?.usableDirections ?? spot.usableDirections;
  if (!usable || usable.length === 0) return null;
  return {
    usableDirections: usable,
    shoreNormalDeg: osm?.shoreNormalDeg ?? spot.shoreNormalDeg,
  };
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

// "Small island" countries where the country name IS the destination users
// mentally book to. For these, the destination card should say "Aruba" or
// "Bonaire", not the name of a specific beach on the island. Curated list —
// covers the small-country / island-nation case where there's typically one
// commercial airport and the whole island is the kite destination.
const SMALL_ISLAND_COUNTRIES: ReadonlySet<string> = new Set([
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
]);

// Spelling/diacritic variants that should resolve to the same island so a spot
// tagged with either form matches the same small-island entry.
const DEST_NAME_ALIASES: ReadonlyMap<string, string> = new Map([
  ["cabo verde", "cape verde"],
  ["iles de la madeleine", "iles-de-la-madeleine"],
  ["îles de la madeleine", "iles-de-la-madeleine"],
  ["iles-de-la-madeleine", "iles-de-la-madeleine"],
  ["cap-aux-meules", "iles-de-la-madeleine"],
  ["cap aux meules", "iles-de-la-madeleine"],
  ["magdalen islands", "iles-de-la-madeleine"],
]);

/** User-facing titles for alias clusters (dedupe keys use normalizeDestName). */
const CANONICAL_DEST_DISPLAY: ReadonlyMap<string, string> = new Map([
  ["iles-de-la-madeleine", "Îles-de-la-Madeleine"],
]);

function normalizeDestName(s: string): string {
  const base = s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .trim();
  return DEST_NAME_ALIASES.get(base) ?? base;
}

const SMALL_ISLAND_COUNTRIES_NORMALIZED: ReadonlySet<string> = new Set(
  Array.from(SMALL_ISLAND_COUNTRIES, normalizeDestName),
);

function isSmallIslandCountry(country: string): boolean {
  return SMALL_ISLAND_COUNTRIES_NORMALIZED.has(normalizeDestName(country));
}

/**
 * Human-friendly title for a destination card.
 *
 * Rules (in order):
 * 1. Small-island country → use the country itself. "Aruba" not "Boca Grandi";
 *    "Bonaire" not "Atlantis". Users think of the destination as the island.
 * 2. Otherwise → most common `closestCity` among constituent spots, with any
 *    parenthetical disambiguation stripped ("Adicora (Paraguaná)" → "Adicora",
 *    "Kalpitiya (Karaitivu Island)" → "Kalpitiya").
 * 3. Fall back to the first spot's name if no closestCity is set anywhere.
 *
 * The country is shown separately in the card's subtitle row so the user
 * still sees country + spot count regardless of which rule fired.
 */
function canonicalDestinationTitle(dest: Destination): string | null {
  for (const spot of dest.spots) {
    const keys = [
      normalizeDestName(spot.name),
      spot.closestCity ? normalizeDestName(spot.closestCity.split(" (")[0]) : "",
      spot.closestCity
        ? normalizeDestName(spot.closestCity.replace(/[()]/g, " "))
        : "",
    ].filter(Boolean);
    for (const key of keys) {
      const title = CANONICAL_DEST_DISPLAY.get(key);
      if (title) return title;
    }
  }
  return null;
}

export function destinationDisplayName(dest: Destination): string {
  const canonical = canonicalDestinationTitle(dest);
  if (canonical) return canonical;

  if (isSmallIslandCountry(dest.country)) {
    // Most small-island countries have one cluster — country name reads
    // best ("Bonaire", "Aruba"). But multi-island nations like Saint
    // Vincent and the Grenadines have separate kite clusters per island
    // (bqu = Bequia, uni = Union Island), and the country-name short-
    // circuit makes the cards visually identical. closestCity follows
    // the convention "Town (Island)" for these — pull the island out
    // when it disambiguates from the country itself.
    const islands = new Set<string>();
    for (const spot of dest.spots) {
      const match = spot.closestCity?.match(/\(([^)]+)\)/);
      const island = match?.[1]?.trim();
      if (island && island.toLowerCase() !== dest.country.toLowerCase()) {
        islands.add(island);
      }
    }
    if (islands.size === 1) {
      return Array.from(islands)[0];
    }
    return dest.country;
  }
  // Single-spot destination → title by the spot itself, not its nearest town.
  // A kitesurfer searches for the spot ("Cayo Guillermo"), not the closest city
  // ("Caibarién") — and several spots share a city, so the city alone makes
  // distinct destinations look identical. Country stays in the subtitle row.
  if (dest.spots.length === 1) {
    return dest.spots[0].name.split(" (")[0].trim();
  }
  const cityCounts = new Map<string, number>();
  for (const spot of dest.spots) {
    const city = spot.closestCity;
    if (!city) continue;
    const normalized = city.split(" (")[0].trim();
    cityCounts.set(normalized, (cityCounts.get(normalized) ?? 0) + 1);
  }
  if (cityCounts.size > 0) {
    let bestCity = "";
    let bestCount = 0;
    for (const [city, count] of cityCounts) {
      if (count > bestCount) {
        bestCity = city;
        bestCount = count;
      }
    }
    return bestCity;
  }
  return dest.spots[0]?.closestCity?.split(" (")[0].trim() ?? dest.spots[0]?.name ?? "Unknown";
}

/** Stable key for collapsing duplicate user-facing destination titles. */
export function destinationDedupeKey(dest: Destination): string {
  const title = destinationDisplayName(dest);
  return `${normalizeDestName(title)}|${normalizeDestName(dest.country)}`;
}

// Canonical commercial airport for the destination. Phase 03.2 patched all
// indirect spots so their nearestAirport now points at the commercial hub,
// meaning the most-common nearestAirport across constituents IS the
// destination's commercial entry point. Tie-break by alphabetical order so
// the choice is deterministic across builds.
//
// Final pass: commercialHubFor() remaps a handful of regional airports that
// Duffel can't quote (RMF, MYD, PHH, HFA) to their commercial hubs (HRG, MBA,
// SGN, TLV). Without this, the per-destination price call returns api_error,
// the card falls back to a Skyscanner CTA, and the windValue sort demotes
// the destination — even though there IS a bookable hub-and-drive route
// the user would happily take.
export function representativeAirport(dest: Destination): string {
  if (dest.spots.length === 0) return commercialHubFor(dest.primaryAirport);
  const counts = new Map<string, number>();
  for (const spot of dest.spots) {
    const iata = spot.nearestAirport;
    if (!iata) continue;
    counts.set(iata, (counts.get(iata) ?? 0) + 1);
  }
  if (counts.size === 0) return commercialHubFor(dest.primaryAirport);
  let bestIata = dest.primaryAirport;
  let bestCount = -1;
  for (const [iata, count] of counts) {
    if (count > bestCount || (count === bestCount && iata < bestIata)) {
      bestIata = iata;
      bestCount = count;
    }
  }
  return commercialHubFor(bestIata);
}

// Group a list of RankedSpots by destinationId, returning one RankedDestination
// per cluster with `best` set to the FIRST constituent encountered in the
// input order. The input is `sortedSpots` (already in the user's active sort
// order), so `members[0]` is the spot that drove this destination's rank.
// Using it as `best` keeps the card's displayed metrics (ride%, stars,
// wind speed) consistent with the position the user sees the card at —
// previously this was sorted by windScore and could pick a different
// constituent than the one that earned the rank, causing the visible
// numbers to jump non-monotonically down the list.
//
// A spot missing destinationId can still use the unambiguous location mapping
// resolved in the default registry above. `spots` preserves input order so the
// +N expand pill also matches the active sort.
export function aggregateSpotsByDestination(
  spots: readonly RankedSpot[],
): RankedDestination[] {
  const cache = getDefaultCache();
  const grouped = new Map<string, RankedSpot[]>();
  for (const ranked of spots) {
    const destId = ranked.spot.destinationId ?? cache.bySpot.get(ranked.spot.id)?.id;
    if (!destId) continue;
    const list = grouped.get(destId);
    if (list) list.push(ranked);
    else grouped.set(destId, [ranked]);
  }

  const destLookup = new Map(cache.destinations.map((d) => [d.id, d]));

  const result: RankedDestination[] = [];
  for (const [destId, members] of grouped) {
    const destination = destLookup.get(destId);
    if (!destination) continue; // spot's destinationId references a destination not in the registry
    const best = members[0]; // driven by active sort order, not windScore
    const hasTransfer = members.some((r) => r.spot.transfer != null);
    result.push({
      destination,
      best,
      spots: members,
      hasTransfer,
      spotCount: members.length,
    });
  }
  return result;
}
