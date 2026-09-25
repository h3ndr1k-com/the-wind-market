// Pure ranking for GET /api/trending (live Wind Value). Homepage Trending no
// longer uses this path — it renders from the climatology snapshot instead.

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
    const summary = summarizeSpotPageWind(hourly, sport, 15, spot.id);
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
  maxPerCountry: number = 1,
  skipCountries: Set<string> = new Set(),
): TrendingLiveCard[] {
  const byDest = new Map<string, number>();
  const countryCount = new Map<string, number>();
  for (const c of skipCountries) countryCount.set(c, maxPerCountry);
  const out: TrendingLiveCard[] = [];
  for (const e of scored) {
    if (e.windValueStars < minStars) continue;
    const key = e.spot.destinationId ?? e.spot.id;
    if (skipDestinations.has(key)) continue;
    const at = byDest.get(key);
    if (at === undefined) {
      const country = e.spot.country || "Unknown";
      const n = countryCount.get(country) ?? 0;
      if (n >= maxPerCountry) continue;
      countryCount.set(country, n + 1);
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
  const primary = clusterScored(scored, minStars, limit, new Set(), 1);
  const qualifyingCountries = new Set(
    scored
      .filter((s) => s.windValueStars >= minStars)
      .map((s) => s.spot.country),
  );
  // Only stack extra destinations from the same country when the live world
  // list is a single nation (Cape Verde trade-wind days).
  if (primary.length < limit && qualifyingCountries.size <= 1) {
    const used = new Set(primary.map((c) => c.destinationId));
    const extra = clusterScored(
      scored,
      minStars,
      limit - primary.length,
      used,
      99,
    );
    primary.push(...extra);
  }
  if (primary.length >= TRENDING_MIN_DISPLAY || primary.length >= limit) {
    return primary.slice(0, limit);
  }

  const used = new Set(primary.map((c) => c.destinationId));
  const usedCountries = new Set(primary.map((c) => c.country));
  const backfill = clusterScored(
    scored,
    TRENDING_BACKFILL_MIN_STARS,
    limit - primary.length,
    used,
    1,
    usedCountries,
  );
  return [...primary, ...backfill].slice(0, limit);
}
