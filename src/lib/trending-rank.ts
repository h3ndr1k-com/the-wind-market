// Pure ranking for homepage Trending: worldwide fly-to spots by live Wind
// Value, floor at MIN_TRENDING_STARS. Used by GET /api/trending so the row
// always shows the windiest spots right now — not a monthly climatology pool.

import type { SportMode } from "@/components/providers/sport-mode-provider";
import { filterFlyToDestinations } from "@/lib/fly-to-spots";
import { summarizeSpotPageWind } from "@/lib/scoring";
import {
  MIN_TRENDING_STARS,
  TRENDING_BACKFILL_MIN_STARS,
  TRENDING_COUNT,
  TRENDING_MIN_DISPLAY,
} from "@/lib/trending-window";
import { getBestSeasonLabel } from "@/lib/best-season";
import type { HourlyWind, KiteSpot } from "@/types";

export interface TrendingLiveCard {
  spotId: string;
  destinationId: string;
  name: string;
  country: string;
  skillLevels: KiteSpot["skillLevels"];
  conditions: KiteSpot["conditions"];
  windValueStars: number;
  avgWindSpeedKts: number;
  siblingNames: string[];
  nearestAirport: string;
  beginnerFriendly: boolean;
  bestSeasonLabel: string;
}

type ScoredSpot = {
  spot: KiteSpot;
  windValueStars: number;
  avgWindSpeedKts: number;
};

function scoreFlyToSpots(
  spots: KiteSpot[],
  forecasts: Map<string, HourlyWind[]>,
  sport: SportMode,
): ScoredSpot[] {
  const flyTo = filterFlyToDestinations(spots);
  const scored: ScoredSpot[] = [];
  for (const spot of flyTo) {
    const hourly = forecasts.get(spot.id);
    if (!hourly || hourly.length === 0) continue;
    const summary = summarizeSpotPageWind(hourly, sport);
    scored.push({
      spot,
      windValueStars: summary.windValueStars,
      avgWindSpeedKts: summary.avgWindSpeedKts,
    });
  }
  scored.sort((a, b) => {
    const starDiff = b.windValueStars - a.windValueStars;
    if (starDiff !== 0) return starDiff;
    return b.avgWindSpeedKts - a.avgWindSpeedKts;
  });
  return scored;
}

function clusterScored(
  scored: ScoredSpot[],
  minStars: number,
  limit: number,
  skipDestinations: Set<string> = new Set(),
): TrendingLiveCard[] {
  const byDest = new Map<string, number>();
  const out: TrendingLiveCard[] = [];
  for (const e of scored) {
    if (e.windValueStars < minStars) continue;
    const key = e.spot.destinationId ?? e.spot.id;
    if (skipDestinations.has(key)) continue;
    const at = byDest.get(key);
    if (at === undefined) {
      byDest.set(key, out.length);
      const season = getBestSeasonLabel(e.spot);
      out.push({
        spotId: e.spot.id,
        destinationId: key,
        name: e.spot.name,
        country: e.spot.country,
        skillLevels: e.spot.skillLevels,
        conditions: e.spot.conditions,
        windValueStars: e.windValueStars,
        avgWindSpeedKts: e.avgWindSpeedKts,
        siblingNames: [],
        nearestAirport: e.spot.nearestAirport,
        beginnerFriendly: e.spot.skillLevels.includes("beginner"),
        bestSeasonLabel: season,
      });
      if (out.length >= limit) break;
    } else {
      out[at].siblingNames.push(e.spot.name);
    }
  }
  return out;
}

export function rankTrendingWorldwide(
  spots: KiteSpot[],
  forecasts: Map<string, HourlyWind[]>,
  sport: SportMode = "kite",
  limit: number = TRENDING_COUNT,
  minStars: number = MIN_TRENDING_STARS,
): TrendingLiveCard[] {
  const scored = scoreFlyToSpots(spots, forecasts, sport);
  const primary = clusterScored(scored, minStars, limit);
  if (primary.length >= TRENDING_MIN_DISPLAY || primary.length >= limit) {
    return primary;
  }

  const used = new Set(primary.map((c) => c.destinationId));
  const backfill = clusterScored(
    scored,
    TRENDING_BACKFILL_MIN_STARS,
    limit - primary.length,
    used,
  );
  return [...primary, ...backfill].slice(0, limit);
}
