import { KiteSpot, KiteLocation } from "@/types";
import { KITE_LOCATIONS, KITE_SPOTS } from "./spots-data";

export function getAllLocations(): KiteLocation[] {
  return KITE_LOCATIONS;
}

export function getLocationBySlug(slug: string): KiteLocation | null {
  return KITE_LOCATIONS.find((l) => l.slug === slug) ?? null;
}

export function getSpotsByLocationSlug(slug: string): KiteSpot[] {
  return KITE_SPOTS.filter((s) => s.locationSlug === slug);
}

/**
 * Preferred public URL for a location page.
 *
 * When a location has exactly one spot and that spot's id matches the
 * location slug, `/locations/{slug}` and `/spots/{slug}` are near-duplicates
 * (same entity, similar titles). Prefer the spot URL — that's what deals and
 * cards already link to — so both surfaces declare one user-selected canonical.
 *
 * Multi-spot hubs keep `/locations/{slug}` (distinct destination overview).
 */
export function preferredLocationCanonicalPath(slug: string): string {
  const spots = getSpotsByLocationSlug(slug);
  if (spots.length === 1 && spots[0].id === slug) {
    return `/spots/${slug}`;
  }
  return `/locations/${slug}`;
}

/** True when the location URL should be omitted from the sitemap (spot is preferred). */
export function isLocationNearDuplicateOfSpot(slug: string): boolean {
  return preferredLocationCanonicalPath(slug) !== `/locations/${slug}`;
}
