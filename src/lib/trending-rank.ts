// Pure ranking for Trending cards.
// - rankTrendingToday: homepage row — today's daytime kts, 10 kt floor, no backfill.
// - rankTrendingWorldwide: GET /api/trending — 7-day Wind Value (≥4★, may backfill).

import type { SportMode } from "@/components/providers/sport-mode-provider";
import { filterRecommendableSpots } from "@/lib/paused-countries";
import { summarizeSpotPageWind } from "@/lib/scoring";
import { todayWindSummary } from "@/lib/today-wind";
import {
  clusterTrendingByCountryGeo,
  MAX_TRENDING_PER_COUNTRY,
  TRENDING_GEO_CLUSTER_KM,
  type TrendingCoord,
} from "@/lib/trending-cluster";
import {
  MIN_TRENDING_STARS,
  MIN_TRENDING_TODAY_KTS,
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
  const flyTo = filterRecommendableSpots(spots);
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
  skipDestinations: Set<string> = new Set(),
): { cards: TrendingLiveCard[]; coords: Map<string, TrendingCoord> } {
  const byDest = new Map<string, number>();
  const out: TrendingLiveCard[] = [];
  const coords = new Map<string, TrendingCoord>();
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
      coords.set(e.spot.id, { lat: e.spot.lat, lon: e.spot.lon });
    } else {
      out[at].siblingNames.push(e.spot.name);
    }
  }
  return { cards: out, coords };
}

function clusterHeadlines(
  scored: ScoredSpot[],
  minStars: number,
  limit: number,
  skipDestinations: Set<string> = new Set(),
  maxPerCountry: number = MAX_TRENDING_PER_COUNTRY,
): TrendingLiveCard[] {
  const { cards, coords } = clusterScored(scored, minStars, skipDestinations);
  return clusterTrendingByCountryGeo(
    cards,
    coords,
    TRENDING_GEO_CLUSTER_KM,
    maxPerCountry,
  ).slice(0, limit);
}

export function rankTrendingWorldwide(
  spots: KiteSpot[],
  forecasts: Map<string, HourlyWind[]>,
  sport: SportMode = "kite",
  limit: number = TRENDING_COUNT,
  minStars: number = MIN_TRENDING_STARS,
): TrendingLiveCard[] {
  const scored = scoreFlyToSpots(spots, forecasts, sport);
  const qualifyingCountries = new Set(
    scored
      .filter((s) => s.windValueStars >= minStars)
      .map((s) => s.spot.country),
  );
  const primary = clusterHeadlines(scored, minStars, limit);
  // Only stack extra same-country destinations when the live world list is a
  // single nation (Cape Verde trade-wind days).
  if (primary.length < limit && qualifyingCountries.size <= 1) {
    const used = new Set(primary.map((c) => c.destinationId));
    primary.push(
      ...clusterHeadlines(
        scored,
        minStars,
        limit - primary.length,
        used,
        99,
      ),
    );
  }
  if (primary.length >= TRENDING_MIN_DISPLAY || primary.length >= limit) {
    return primary.slice(0, limit);
  }

  const used = new Set(primary.map((c) => c.destinationId));
  const backfill = clusterHeadlines(
    scored,
    TRENDING_BACKFILL_MIN_STARS,
    limit - primary.length,
    used,
  );
  return clusterTrendingByCountryGeo([...primary, ...backfill], coordsFor(scored)).slice(
    0,
    limit,
  );
}

function coordsFor(scored: ScoredSpot[]): Map<string, TrendingCoord> {
  const coords = new Map<string, TrendingCoord>();
  for (const e of scored) {
    coords.set(e.spot.id, { lat: e.spot.lat, lon: e.spot.lon });
  }
  return coords;
}

function scoreTodayFlyTo(
  spots: KiteSpot[],
  forecasts: Map<string, HourlyWind[]>,
): ScoredSpot[] {
  const flyTo = filterRecommendableSpots(spots);
  const scored: ScoredSpot[] = [];
  for (const spot of flyTo) {
    const hourly = forecasts.get(spot.id);
    if (!hourly || hourly.length === 0) continue;
    const live = todayWindSummary(hourly, spot.id);
    if (!live) continue;
    scored.push({
      spot,
      windValueStars: live.stars,
      avgWindSpeedKts: live.kts,
    });
  }
  scored.sort((a, b) => {
    const ktsDiff = b.avgWindSpeedKts - a.avgWindSpeedKts;
    if (ktsDiff !== 0) return ktsDiff;
    return b.windValueStars - a.windValueStars;
  });
  return scored;
}

/**
 * Homepage Trending: worldwide fly-to spots whose **today** daytime mean is
 * ≥ 10 kt. Stars come from that same day. If none qualify, returns [] —
 * never backfills with sub-floor / 3.2★ / climatology placeholders.
 */
export function rankTrendingToday(
  spots: KiteSpot[],
  forecasts: Map<string, HourlyWind[]>,
  limit: number = TRENDING_COUNT,
  minKts: number = MIN_TRENDING_TODAY_KTS,
): TrendingLiveCard[] {
  const scored = scoreTodayFlyTo(spots, forecasts).filter(
    (e) => e.avgWindSpeedKts >= minKts,
  );
  const countries = new Set(scored.map((s) => s.spot.country));
  const primary = clusterHeadlines(scored, 0, limit);
  if (primary.length < limit && countries.size <= 1) {
    const used = new Set(primary.map((c) => c.destinationId));
    primary.push(
      ...clusterHeadlines(scored, 0, limit - primary.length, used, 99),
    );
  }
  return primary.slice(0, limit);
}
