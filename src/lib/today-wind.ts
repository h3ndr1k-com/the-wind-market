import type { HourlyWind } from "@/types";
import { groupForecastByDay } from "@/lib/scoring";
import type { TrendingLiveCard } from "@/lib/trending-rank";

/**
 * Daytime (08–18 local) average knots for the first forecast day — Open-Meteo
 * starts at the spot's current local calendar day, so this is "today".
 * Returns null when the forecast is empty.
 */
export function todayDaytimeAvgKts(hourly: HourlyWind[]): number | null {
  if (!hourly || hourly.length === 0) return null;
  const days = groupForecastByDay(hourly, "kite");
  const today = days[0];
  if (!today) return null;
  const n = today.avgSpeedKts;
  if (!Number.isFinite(n)) return null;
  return Math.round(n);
}

/** Overlay today's live kts onto snapshot cards. Missing forecasts → 0. */
export function applyTodayWindKts(
  cards: TrendingLiveCard[],
  forecasts: Map<string, HourlyWind[]>,
): TrendingLiveCard[] {
  return cards.map((card) => {
    const hourly = forecasts.get(card.spotId);
    const kts = hourly ? todayDaytimeAvgKts(hourly) : null;
    return { ...card, avgWindSpeedKts: kts ?? 0 };
  });
}

/** Live kts descending; spots still waiting on a forecast stay at the end. */
export function sortByTodayKts(cards: TrendingLiveCard[]): TrendingLiveCard[] {
  return [...cards].sort((a, b) => {
    const aLive = a.avgWindSpeedKts > 0 ? 1 : 0;
    const bLive = b.avgWindSpeedKts > 0 ? 1 : 0;
    if (aLive !== bLive) return bLive - aLive;
    return b.avgWindSpeedKts - a.avgWindSpeedKts;
  });
}
