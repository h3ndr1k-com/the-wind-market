import { KiteSpot } from "@/types";
import { KITE_SPOTS } from "./spots-data";

// Phase 1: Use hardcoded spot data.
// Phase 2: Switch to Supabase queries once the locations + updated spots tables are live.

export async function getAllSpots(): Promise<KiteSpot[]> {
  return KITE_SPOTS;
}

export async function getSpotBySlug(slug: string): Promise<KiteSpot | null> {
  return KITE_SPOTS.find((s) => s.id === slug) ?? null;
}
