import type { HourlyWind } from "@/types";
import { calculateWindValueScore, groupForecastByDay } from "@/lib/scoring";
import type { TrendingLiveCard } from "@/lib/trending-rank";
import { MIN_TRENDING_TODAY_KTS } from "@/lib/trending-window";

export interface TodayWindSummary {
  kts: number;
  stars: number;
}

/**
 * Daytime (08–18 local) average knots for the first forecast day — Open-Meteo
 * starts at the spot's current local calendar day, so this is "today".
 * Returns null when the forecast is empty.
 */
export function todayDaytimeAvgKts(hourly: HourlyWind[]): number | null {
  return todayWindSummary(hourly)?.kts ?? null;
}

/**
 * Today's live wind for a trending card: daytime mean kts (rounded the same
 * way the card displays) plus Wind Value stars from that same day — not a
 * 7-day or climatology clone.
 */
export function todayWindSummary(
  hourly: HourlyWind[],
  spotId?: string,
): TodayWindSummary | null {
  if (!hourly || hourly.length === 0) return null;
  const days = groupForecastByDay(hourly, "kite", spotId);
  const today = days[0];
  if (!today) return null;
  if (!Number.isFinite(today.avgSpeedKts)) return null;
  const hours =
    today.daytime.length > 0 ? today.daytime.length : today.all.length;
  const rideableHoursPct =
    hours > 0 ? Math.round((today.kiteableHours / hours) * 100) : 0;
  const { stars } = calculateWindValueScore({
    avgWindKts: today.avgSpeedKts,
    rideableHoursPct,
  });
  return { kts: Math.round(today.avgSpeedKts), stars };
}

/** Overlay today's live kts and stars. Missing forecasts → 0 / 0. */
export function applyTodayWindKts(
  cards: TrendingLiveCard[],
  forecasts: Map<string, HourlyWind[]>,
): TrendingLiveCard[] {
  return cards.map((card) => {
    const hourly = forecasts.get(card.spotId);
    const live = hourly ? todayWindSummary(hourly, card.spotId) : null;
    return {
      ...card,
      avgWindSpeedKts: live?.kts ?? 0,
      windValueStars: live?.stars ?? 0,
    };
  });
}

/**
 * Keep only cards at or above today's knot floor. No backfill — an empty
 * result means "nothing worldwide is at 10 kt today".
 */
export function filterByMinTodayKts(
  cards: TrendingLiveCard[],
  minKts: number = MIN_TRENDING_TODAY_KTS,
): TrendingLiveCard[] {
  return cards.filter((c) => c.avgWindSpeedKts >= minKts);
}

/** Live kts descending; spots still waiting on a forecast stay at the end. */
export function sortByTodayKts(cards: TrendingLiveCard[]): TrendingLiveCard[] {
  return [...cards].sort((a, b) => {
    const aLive = a.avgWindSpeedKts > 0 ? 1 : 0;
    const bLive = b.avgWindSpeedKts > 0 ? 1 : 0;
    if (aLive !== bLive) return bLive - aLive;
    const kts = b.avgWindSpeedKts - a.avgWindSpeedKts;
    if (kts !== 0) return kts;
    return b.windValueStars - a.windValueStars;
  });
}
