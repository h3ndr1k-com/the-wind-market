// Pure ranking for live Trending: rideable wind over the next 3 days.
// Homepage and GET /api/trending both consume a persisted snapshot of this
// ranking (refreshed every 3 days). This module does not fetch Open-Meteo.

import type { SportMode } from "@/components/providers/sport-mode-provider";
import { filterFlyToDestinations } from "@/lib/fly-to-spots";
import { summarizeTrendingWindow } from "@/lib/scoring";
import { MIN_TRENDING_STARS, TRENDING_COUNT } from "@/lib/trending-window";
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
  minRideableKts: number;
  maxRideableKts: number;
  siblingNames: string[];
  nearestAirport: string;
  beginnerFriendly: boolean;
  kiteableDays: number;
}

type ScoredSpot = {
  spot: KiteSpot;
  windValueStars: number;
  avgWindSpeedKts: number;
  minRideableKts: number;
  maxRideableKts: number;
  kiteableDays: number;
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
    const summary = summarizeTrendingWindow(hourly, sport, spot.id);
    if (!summary) continue;
    if (summary.windValueStars < MIN_TRENDING_STARS) continue;
    scored.push({
      spot,
      windValueStars: summary.windValueStars,
      avgWindSpeedKts: summary.avgWindSpeedKts,
      minRideableKts: summary.minRideableKts,
      maxRideableKts: summary.maxRideableKts,
      kiteableDays: summary.kiteableDays,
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
  limit: number,
): TrendingLiveCard[] {
  const byDest = new Map<string, number>();
  const out: TrendingLiveCard[] = [];
  for (const e of scored) {
    const key = e.spot.destinationId ?? e.spot.id;
    const at = byDest.get(key);
    if (at === undefined) {
      byDest.set(key, out.length);
      out.push({
        spotId: e.spot.id,
        destinationId: key,
        name: e.spot.name,
        country: e.spot.country,
        skillLevels: e.spot.skillLevels,
        conditions: e.spot.conditions,
        windValueStars: e.windValueStars,
        avgWindSpeedKts: e.avgWindSpeedKts,
        minRideableKts: e.minRideableKts,
        maxRideableKts: e.maxRideableKts,
        siblingNames: [],
        nearestAirport: e.spot.nearestAirport,
        beginnerFriendly: e.spot.skillLevels.includes("beginner"),
        kiteableDays: e.kiteableDays,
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
): TrendingLiveCard[] {
  const scored = scoreFlyToSpots(spots, forecasts, sport);
  return clusterScored(scored, limit);
}
