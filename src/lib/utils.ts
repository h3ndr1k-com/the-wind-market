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

export function windQualityLabel(speedKts: number): string {
  if (speedKts < 8) return "Too light";
  if (speedKts < 12) return "Light";
  if (speedKts < 20) return "Good";
  if (speedKts < 30) return "Strong";
  return "Extreme";
}

export function windQualityColor(speedKts: number): string {
  if (speedKts < 8) return "text-on-surface-variant";
  if (speedKts < 12) return "text-sky-500";
  if (speedKts < 20) return "text-emerald-500";
  if (speedKts < 30) return "text-amber-500";
  return "text-red-500";
}

export function windQualityBg(speedKts: number): string {
  if (speedKts < 8) return "bg-surface-container text-on-surface-variant";
  if (speedKts < 12) return "bg-sky-100 text-sky-700";
  if (speedKts < 20) return "bg-emerald-100 text-emerald-700";
  if (speedKts < 30) return "bg-amber-100 text-amber-700";
  return "bg-red-100 text-red-700";
}

export function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

export interface Airport {
  code: string;
  city: string;
  lat: number;
  lon: number;
}

const AIRPORTS: Airport[] = [
  { code: "AMS", city: "Amsterdam", lat: 52.3086, lon: 4.7639 },
  { code: "LHR", city: "London", lat: 51.4700, lon: -0.4543 },
  { code: "CDG", city: "Paris", lat: 49.0097, lon: 2.5479 },
  { code: "FRA", city: "Frankfurt", lat: 50.0333, lon: 8.5706 },
  { code: "MAD", city: "Madrid", lat: 40.4983, lon: -3.5676 },
  { code: "BCN", city: "Barcelona", lat: 41.2971, lon: 2.0785 },
  { code: "FCO", city: "Rome", lat: 41.8003, lon: 12.2389 },
  { code: "IST", city: "Istanbul", lat: 41.2753, lon: 28.7519 },
  { code: "DXB", city: "Dubai", lat: 25.2532, lon: 55.3657 },
  { code: "JFK", city: "New York", lat: 40.6413, lon: -73.7781 },
  { code: "LAX", city: "Los Angeles", lat: 33.9425, lon: -118.4081 },
  { code: "MIA", city: "Miami", lat: 25.7959, lon: -80.2870 },
  { code: "ORD", city: "Chicago", lat: 41.9742, lon: -87.9073 },
  { code: "SFO", city: "San Francisco", lat: 37.6213, lon: -122.3790 },
  { code: "ATL", city: "Atlanta", lat: 33.6407, lon: -84.4277 },
  { code: "DFW", city: "Dallas", lat: 32.8998, lon: -97.0403 },
  { code: "YYZ", city: "Toronto", lat: 43.6777, lon: -79.6248 },
  { code: "GRU", city: "Sao Paulo", lat: -23.4356, lon: -46.4731 },
  { code: "EZE", city: "Buenos Aires", lat: -34.8222, lon: -58.5358 },
  { code: "BOG", city: "Bogota", lat: 4.7016, lon: -74.1469 },
  { code: "CUN", city: "Cancun", lat: 21.0365, lon: -86.8771 },
  { code: "NRT", city: "Tokyo", lat: 35.7720, lon: 140.3929 },
  { code: "SIN", city: "Singapore", lat: 1.3644, lon: 103.9915 },
  { code: "BKK", city: "Bangkok", lat: 13.6900, lon: 100.7501 },
  { code: "HKG", city: "Hong Kong", lat: 22.3080, lon: 113.9185 },
  { code: "SYD", city: "Sydney", lat: -33.9461, lon: 151.1772 },
  { code: "CPT", city: "Cape Town", lat: -33.9715, lon: 18.6021 },
  { code: "JNB", city: "Johannesburg", lat: -26.1392, lon: 28.2460 },
  { code: "NBO", city: "Nairobi", lat: -1.3192, lon: 36.9278 },
  { code: "CMN", city: "Casablanca", lat: 33.3675, lon: -7.5898 },
  { code: "CAI", city: "Cairo", lat: 30.1219, lon: 31.4056 },
  { code: "LIS", city: "Lisbon", lat: 38.7756, lon: -9.1354 },
  { code: "TFS", city: "Tenerife", lat: 28.0445, lon: -16.5725 },
  { code: "FUE", city: "Fuerteventura", lat: 28.4527, lon: -13.8638 },
  { code: "MRU", city: "Mauritius", lat: -20.4302, lon: 57.6836 },
  { code: "ZNZ", city: "Zanzibar", lat: -6.2220, lon: 39.2249 },
  { code: "MLE", city: "Male", lat: 4.1918, lon: 73.5292 },
  { code: "DPS", city: "Bali", lat: -8.7482, lon: 115.1672 },
  { code: "PHX", city: "Phoenix", lat: 33.4373, lon: -112.0078 },
  { code: "SEA", city: "Seattle", lat: 47.4502, lon: -122.3088 },
];

export function findNearestAirport(lat: number, lon: number): Airport {
  let nearest = AIRPORTS[0];
  let minDist = Infinity;
  for (const airport of AIRPORTS) {
    const dist = haversineDistance(lat, lon, airport.lat, airport.lon);
    if (dist < minDist) {
      minDist = dist;
      nearest = airport;
    }
  }
  return nearest;
}
