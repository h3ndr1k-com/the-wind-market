import data from "./trending-snapshot.json";
import type { RankedSpot } from "@/types";
import { getSpotsByIds } from "./spots-db";
import { climatologyKiteableDaysPct } from "@/lib/climatology-pct";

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
// month.
export function getTrendingForMonth(month: number): TrendingEntry[] {
  return snapshot.byMonth[String(month)] ?? [];
}

// Map snapshot entries → the minimal RankedSpot[] some callers still use.
// Deterministic — no Date/random/geo — so SSR seed and first client render
// produce identical markup when avgWindSpeedKts = meanWindKts.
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
    // Same hours → kiteable-days mapping as climatologyWindValueScore (snapshot
    // generator + spot detail), so seeded stars agree with the snapshot.
    const climDaysPct = climatologyKiteableDaysPct(e.kiteableHoursPerDay);
    out.push({
      spot,
      windScore: 0,
      proximityScore: 0,
      compositeScore: 0,
      avgWindSpeedKts: e.meanWindKts,
      peakWindSpeedKts: e.meanWindKts * 1.35,
      dominantDirection: 225,
      forecast: [],
      kiteableDaysPct: climDaysPct,
    });
  }
  return out;
}
