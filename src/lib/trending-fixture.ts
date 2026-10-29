import {
  MIN_TRENDING_TODAY_KTS,
  TRENDING_COUNT,
  getHomepageTrendingCards,
} from "@/lib/trending-window";
import type { TrendingLiveCard } from "@/lib/trending-rank";

/**
 * Local / Playwright only. Production and Vercel preview keep the live L2
 * path. `next dev` has no wind_forecast_cache, so without this the home row
 * is an honest-looking empty state that is actually a missing cache.
 */
export function shouldServeTrendingFixture(): boolean {
  return process.env.NODE_ENV === "development";
}

/** Climatology snapshot cards that already clear the 10 kt floor. */
export function trendingFixtureCards(
  today: Date = new Date(),
): TrendingLiveCard[] {
  return getHomepageTrendingCards(today, TRENDING_COUNT).filter(
    (card) => card.avgWindSpeedKts >= MIN_TRENDING_TODAY_KTS,
  );
}
