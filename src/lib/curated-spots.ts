// src/lib/curated-spots.ts
// Single source of truth for "which spots count as real destinations".
//
// Why: our dataset is mixed — ~60 curated kite spots with proper metadata,
// plus ~400 OSM-imported points that are lower quality (duplicate entries,
// non-Latin names, or just geocoded dots with no real description). Before
// this filter, /api/wind fetched Open-Meteo forecasts for ALL of them,
// which took 20-30s and burned the rate limit. With it, we fetch ~60
// forecasts and the /deals page loads fast.
//
// Criteria are intentionally conservative: if a spot passes, we treat it
// as a real destination anywhere in the app. If you want to surface OSM
// data in some other UX later (a global map, say), filter differently there.

import type { KiteSpot } from "@/types";

// Latin-script name matcher. Covers ASCII + Latin-1 Supplement + Latin
// Extended-A + Latin Extended Additional. Accepts accented names like
// "Valdevaqueros" and "São Paulo"; rejects Hebrew, Arabic, Cyrillic, CJK.
// When/if we add i18n with transliteration + language pills, drop this.
const LATIN_NAME = /^[\x00-\x7FÀ-ſḀ-ỿ'’\-\s().,&/]+$/;

export function isCuratedSpot(spot: KiteSpot): boolean {
  if (spot.description.startsWith("OSM-imported")) return false;
  if (!LATIN_NAME.test(spot.name)) return false;
  return true;
}

export function curatedSpots<T extends KiteSpot>(spots: T[]): T[] {
  return spots.filter(isCuratedSpot);
}
