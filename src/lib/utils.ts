import {
  findNearestAirport as findNearestCatalogAirport,
  getAirportByIata,
} from "@/lib/airports";

const CARDINALS = [
  "N", "NNE", "NE", "ENE", "E", "ESE", "SE", "SSE",
  "S", "SSW", "SW", "WSW", "W", "WNW", "NW", "NNW",
];

export function degreesToCardinal(deg: number): string {
  const index = Math.round(((deg % 360) + 360) % 360 / 22.5) % 16;
  return CARDINALS[index];
}

export function haversineDistance(
  lat1: number, lon1: number,
  lat2: number, lon2: number
): number {
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) *
    Math.sin(dLon / 2) * Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

function toRad(deg: number): number {
  return deg * (Math.PI / 180);
}

export function formatDate(date: Date): string {
  return date.toLocaleDateString("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
  });
}

// YYYY-MM-DD from a LOCAL Date's calendar day. Never use
// toISOString().slice(0, 10) for route keys or trip windows: it converts to
// UTC first, which shifts local-midnight dates to the previous day in UTC+
// timezones — a Dublin browser then builds Friday keys that never match the
// Saturday keys the UTC servers warm into the L2 price cache.
export function ymdLocal(d: Date): string {
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${d.getFullYear()}-${m}-${day}`;
}

// 3-letter lowercase month abbreviations. Source of truth for the
// `months=jan,feb,mar` URL param on /deals + the flex-mode chip strip in
// search-window.tsx. Index = monthIdx (0=Jan..11=Dec) so direct array
// lookup works both ways.
export const MONTH_ABBREV = [
  "jan", "feb", "mar", "apr", "may", "jun",
  "jul", "aug", "sep", "oct", "nov", "dec",
] as const;

export function monthIdxToAbbrev(idx: number): string {
  return MONTH_ABBREV[((idx % 12) + 12) % 12];
}

export function monthAbbrevToIdx(abbrev: string): number {
  return MONTH_ABBREV.indexOf(abbrev.toLowerCase() as typeof MONTH_ABBREV[number]);
}

export function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

export function hourFromTime(time: string): number {
  return parseInt(time.split("T")[1]?.split(":")[0], 10);
}

export interface Airport {
  code: string;
  city: string;
  lat: number;
  lon: number;
}

// Geo nearest-hub uses the full OurAirports-generated catalog (via airports.ts).
// Kept as a thin adapter so existing callers that expect `{ code, city, lat, lon }`
// keep working without importing the richer Airport type from airports.ts.
export function findNearestAirport(lat: number, lon: number): Airport {
  const nearest = findNearestCatalogAirport(lat, lon);
  return {
    code: nearest.iata,
    city: nearest.city,
    lat: nearest.lat,
    lon: nearest.lon,
  };
}

export function findGeolocationAirportByCode(code: string): Airport | undefined {
  const a = getAirportByIata(code);
  if (!a || typeof a.lat !== "number" || typeof a.lon !== "number") return undefined;
  return { code: a.iata, city: a.city, lat: a.lat, lon: a.lon };
}
