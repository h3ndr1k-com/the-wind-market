/**
 * Spot hero image resolver.
 *
 * Lookup order:
 *   1. MANUAL_OVERRIDES — curated hand-picked photos for flagship spots.
 *   2. generated JSON — photos scraped from Google Maps via .tmp/apify/.
 *   3. PLACEHOLDER — neutral beach photo used when the spot is unknown.
 *
 * Keys are spot.id (NOT locationSlug). The scraper emits one entry per
 * KITE_SPOTS row and the resolver receives the spot's id, so the mapping
 * is one-to-one. Previous versions keyed by locationSlug, but every spot
 * in a location-cluster would share the same photo — and most lookups
 * silently fell back to PLACEHOLDER because the keys never matched.
 *
 * To add or upgrade a hero image for a specific spot, put the id and URL
 * into MANUAL_OVERRIDES below. Any HTTPS host must also be allowed in
 * next.config.ts under images.remotePatterns.
 */

import generated from "./spot-images.generated.json";

const PLACEHOLDER =
  "https://images.unsplash.com/photo-1507525428034-b723cf961d3e?w=1600&h=900&fit=crop&crop=center";

// Hand-picked overrides. Keyed by KiteSpot.id. Leave empty to rely entirely
// on the auto-fetched imagery.
const MANUAL_OVERRIDES: Record<string, string> = {};

type GeneratedEntry = { url: string; source: string; title: string };
const GENERATED = generated as Record<string, GeneratedEntry>;

export function getSpotImage(spotId?: string | null): string {
  if (!spotId) return PLACEHOLDER;
  return MANUAL_OVERRIDES[spotId] ?? GENERATED[spotId]?.url ?? PLACEHOLDER;
}
