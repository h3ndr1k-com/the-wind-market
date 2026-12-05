import { KiteSpot } from "@/types";
import { KITE_SPOTS } from "./spots-data";
import { resolveSpotId } from "./spot-aliases";

// Phase 1: Use hardcoded spot data.
// Phase 2: Switch to Supabase queries once the locations + updated spots tables are live.

// Indexed once at module load so route handlers can resolve N spot IDs in
// O(N) lookups instead of N × 339 linear scans on every wind request.
const SPOTS_BY_ID = new Map<string, KiteSpot>(KITE_SPOTS.map((s) => [s.id, s]));

export async function getAllSpots(): Promise<KiteSpot[]> {
  return KITE_SPOTS;
}

/**
 * Look up a spot by id, following renamed/merged ids (spot-aliases.ts), so
 * ids stored in favorites, alerts, trips and reviews keep resolving.
 */
export function getSpotById(id: string | null | undefined): KiteSpot | undefined {
  if (!id) return undefined;
  return SPOTS_BY_ID.get(id) ?? SPOTS_BY_ID.get(resolveSpotId(id));
}

export async function getSpotBySlug(slug: string): Promise<KiteSpot | null> {
  return getSpotById(slug) ?? null;
}

// Resolve a list of spot IDs to KiteSpot objects, preserving caller order
// and silently dropping unknown IDs. Used by hot paths like /api/wind.
export function getSpotsByIds(ids: readonly string[]): KiteSpot[] {
  const out: KiteSpot[] = [];
  for (const id of ids) {
    const spot = getSpotById(id);
    if (spot) out.push(spot);
  }
  return out;
}
