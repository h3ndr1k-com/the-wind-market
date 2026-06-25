import data from "./trending-snapshot.json";
import type { RankedSpot } from "@/types";
import { getSpotsByIds } from "./spots-db";

// One headline card for the home "Trending Spots" row, precomputed from
// climatology per calendar month by scripts/build-trending-snapshot.mjs. The
// stars come from the SAME climatology branch the spot detail page uses, so a
// spot reads identically on the home row and on its own page.
export interface TrendingEntry {
  destinationId: string;
  headlineSpotId: string;
  name: string;
  country: string;
  nearestAirport: string;
  siblingNames: string[];
  windValueStars: number;
  kiteableHoursPerDay: number;
  meanWindKts: number;
}

interface TrendingSnapshot {
  generatedAt: string;
  version: number;
  byMonth: Record<string, TrendingEntry[]>;
}

const snapshot = data as TrendingSnapshot;

// month: 1-12. Returns the precomputed headline cards for that month (already
// sorted by stars descending, capped per month). Empty array for an unknown
// month — caller falls back to the live climatology rank.
export function getTrendingForMonth(month: number): TrendingEntry[] {
  return snapshot.byMonth[String(month)] ?? [];
}

// Map snapshot entries → the minimal RankedSpot[] the Trending row consumes for
// its instant (Phase-1) render. Deterministic — no Date/random/geo — so the SSR
// seed and the first client render produce identical markup.
//
// The row recomputes its star via calculateWindValueScore({ avgWindKts,
// rideableHoursPct, kiteableDaysPct }). Seeding avgWindSpeedKts = meanWindKts
// and kiteableDaysPct = climRidePct (the same inputs the snapshot used) makes
// that recompute reproduce the snapshot's windValueStars exactly. forecast is
// empty so live wind overwrites it in place (Phase 2) and avgGust reads 0 until
// then. dominantDirection is fixed (matches HomeClient's Phase-1 placeholder).
export function trendingEntriesToRankedSpots(
  entries: TrendingEntry[],
): RankedSpot[] {
  const spots = new Map(
    getSpotsByIds(entries.map((e) => e.headlineSpotId)).map((s) => [s.id, s]),
  );
  const out: RankedSpot[] = [];
  for (const e of entries) {
    const spot = spots.get(e.headlineSpotId);
    if (!spot) continue;
    // climRidePct: identical formula to the snapshot generator + spot detail.
    const climRidePct = Math.min(100, (e.kiteableHoursPerDay / 10) * 100);
    out.push({
      spot,
      windScore: 0,
      proximityScore: 0,
      compositeScore: 0,
      avgWindSpeedKts: e.meanWindKts,
      peakWindSpeedKts: e.meanWindKts * 1.35,
      dominantDirection: 225,
      forecast: [],
      kiteableDaysPct: climRidePct,
    });
  }
  return out;
}
