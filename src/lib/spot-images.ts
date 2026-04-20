/**
 * Spot hero image resolver.
 *
 * Lookup order:
 *   1. MANUAL_OVERRIDES — curated hand-picked photos for flagship spots.
 *   2. generated JSON — Wikipedia thumbnails fetched via scripts/fetch-spot-images.mjs.
 *   3. PLACEHOLDER — neutral beach photo used when the slug is unknown.
 *
 * To add or upgrade a hero image for a specific spot, put the slug and URL
 * into MANUAL_OVERRIDES below. Any HTTPS host must also be allowed in
 * next.config.ts under images.remotePatterns.
 */

import generated from "./spot-images.generated.json";

const PLACEHOLDER =
  "https://images.unsplash.com/photo-1507525428034-b723cf961d3e?w=1600&h=900&fit=crop&crop=center";

// Hand-picked overrides. Keyed by KiteLocation.slug. Leave empty to rely
// entirely on the auto-fetched Wikipedia imagery.
const MANUAL_OVERRIDES: Record<string, string> = {};

type GeneratedEntry = { url: string; source: string; title: string };
const GENERATED = generated as Record<string, GeneratedEntry>;

export function getSpotImage(locationSlug?: string | null): string {
  if (!locationSlug) return PLACEHOLDER;
  return MANUAL_OVERRIDES[locationSlug] ?? GENERATED[locationSlug]?.url ?? PLACEHOLDER;
}
