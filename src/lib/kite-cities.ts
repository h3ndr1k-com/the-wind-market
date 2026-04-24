// src/lib/kite-cities.ts
// Unified city+country index used by the "Where you've kited" autocomplete.
// Sources merged at module load:
//   - KITE_LOCATIONS (curated kite destinations by city)
//   - KITE_SPOTS     (spot-level entries; their locationSlug is humanized
//                     when it isn't already a KITE_LOCATION — e.g. "byron-bay")
//   - CITY_AIRPORTS  (general travel hubs; useful when the user's spot
//                     doubles as a travel hub we already know)
// Dedupe key is case-insensitive `${city}|${country}`.

import { KITE_LOCATIONS, KITE_SPOTS } from "./spots-data";
import { CITY_AIRPORTS } from "./city-airports";

export interface KiteCity {
  city: string;
  country: string;
}

const humanize = (slug: string): string =>
  slug
    .split("-")
    .map((w) => (w.length ? w[0].toUpperCase() + w.slice(1) : w))
    .join(" ");

function buildIndex(): KiteCity[] {
  const byKey = new Map<string, KiteCity>();
  const add = (city: string, country: string) => {
    const c = city.trim();
    const co = country.trim();
    if (!c || !co) return;
    const k = `${c.toLowerCase()}|${co.toLowerCase()}`;
    if (!byKey.has(k)) byKey.set(k, { city: c, country: co });
  };

  for (const loc of KITE_LOCATIONS) add(loc.name, loc.country);

  const locSlugs = new Set(KITE_LOCATIONS.map((l) => l.slug));
  for (const s of KITE_SPOTS) {
    if (!locSlugs.has(s.locationSlug)) {
      add(humanize(s.locationSlug), s.country);
    }
  }

  for (const c of CITY_AIRPORTS) add(c.city, c.country);

  return Array.from(byKey.values()).sort((a, b) => a.city.localeCompare(b.city));
}

export const KITE_CITIES: KiteCity[] = buildIndex();

// Two-stage match: prefix wins over substring so "byr" surfaces "Byron Bay"
// ahead of cities that merely contain those letters mid-word. Country matches
// ("australia") are kept but ranked after city hits.
export function suggestCities(query: string, limit = 8): KiteCity[] {
  const q = query.trim().toLowerCase();
  if (!q) return [];

  const cityPrefix: KiteCity[] = [];
  const citySubstr: KiteCity[] = [];
  const countryHits: KiteCity[] = [];

  for (const c of KITE_CITIES) {
    const cl = c.city.toLowerCase();
    const col = c.country.toLowerCase();
    if (cl.startsWith(q)) cityPrefix.push(c);
    else if (cl.includes(q)) citySubstr.push(c);
    else if (col.includes(q)) countryHits.push(c);
    if (cityPrefix.length >= limit) break;
  }

  return [...cityPrefix, ...citySubstr, ...countryHits].slice(0, limit);
}
