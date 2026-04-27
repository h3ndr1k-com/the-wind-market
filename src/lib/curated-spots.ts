// src/lib/curated-spots.ts
// Historically this filtered ~60 curated spots out of a mixed dataset that
// also held ~400 OSM-imported low-quality points. After the 2026-04
// authoritative-list ingest (kitespots/Liste de Spots.xlsx → spots-data.ts),
// every entry in KITE_SPOTS is curated by construction, so the filter is
// trivially true. The function and helper are kept so call sites don't
// need to change — drop the import once consumers migrate.

import type { KiteSpot } from "@/types";

export function isCuratedSpot(): boolean {
  return true;
}

export function curatedSpots<T extends KiteSpot>(spots: T[]): T[] {
  return spots;
}
