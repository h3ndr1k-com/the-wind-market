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
