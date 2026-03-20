/**
 * Spot hero image.
 * Currently using a single verified beach photo as placeholder for all spots.
 * TODO: Replace with per-location curated images once sourced.
 */

const PLACEHOLDER_IMAGE =
  "https://images.unsplash.com/photo-1507525428034-b723cf961d3e?w=1200&h=600&fit=crop&crop=center";

export function getSpotImage(_locationSlug?: string | null): string {
  return PLACEHOLDER_IMAGE;
}
