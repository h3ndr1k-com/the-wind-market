import { KiteSpot, KiteLocation, MockHotel } from "@/types";
import { KITE_LOCATIONS, KITE_SPOTS } from "./spots-data";
import { MOCK_HOTELS } from "./hotels-data";

export function getAllLocations(): KiteLocation[] {
  return KITE_LOCATIONS;
}

export function getLocationBySlug(slug: string): KiteLocation | null {
  return KITE_LOCATIONS.find((l) => l.slug === slug) ?? null;
}

export function getSpotsByLocationSlug(slug: string): KiteSpot[] {
  return KITE_SPOTS.filter((s) => s.locationSlug === slug);
}

export function getHotelsByLocationSlug(slug: string): MockHotel[] {
  return MOCK_HOTELS.filter((h) => h.locationSlug === slug);
}
