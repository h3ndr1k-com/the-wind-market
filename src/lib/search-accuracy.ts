// Product policy: keep search broad, keep numbers honest, bound live APIs.
// See .planning/decisions/ACCURATE-BROAD-SEARCH.md.

/** Open-Meteo forecast length we actually request (wind-api.ts). */
export const FORECAST_HORIZON_DAYS = 14;

/**
 * forecast_days=14 covers today … today+13. A trip departing on day 14 has
 * ZERO forecast days — treating it as "in range" ranked every spot on an
 * empty window and showed "Forecast service temporarily unavailable".
 */
export const LAST_FORECAST_DAY_OFFSET = FORECAST_HORIZON_DAYS - 1;

/** Duffel has no useful inventory past this; UI must not invent a live fare. */
export const MAX_ADVANCE_BOOKING_DAYS = 180;

export type WindSource = "forecast" | "climatology";
export type PriceKind = "live" | "cached" | "typical" | "estimate" | "unavailable";

/**
 * The accurate wind source for a trip. Inside the forecast horizon a live
 * model is the truth; beyond it, climatology is more accurate than stretching
 * a 14-day forecast or hammering Open-Meteo for unused hours.
 */
export function windSourceForTrip(daysUntilDepart: number): WindSource {
  // "forecast" = at least the first trip day is covered; later days past the
  // horizon are filled with climatology (blendForecastWithClimatology).
  return daysUntilDepart <= LAST_FORECAST_DAY_OFFSET ? "forecast" : "climatology";
}

/**
 * Whether /deals should fan out to Open-Meteo for this search.
 * Flex trips only fetch spots whose whole window fits in the live horizon.
 * Fixed trips beyond the horizon rank on climatology with zero live calls.
 */
export function shouldFetchLiveWind(input: {
  isFlexMode: boolean;
  daysUntilDepart: number;
  tripFitsInForecastHorizon: boolean;
}): boolean {
  if (input.isFlexMode) return input.tripFitsInForecastHorizon;
  return windSourceForTrip(input.daysUntilDepart) === "forecast";
}

/**
 * Live Duffel may confirm the visible page, never the catalog.
 * Warm cron + Travelpayouts cover the rest.
 */
export function liveDuffelRouteBudget(visibleCardCount: number): number {
  return Math.max(0, Math.floor(visibleCardCount));
}

/** Deal badges: real provider fares only. Estimates never earn a deal badge. */
export function canBadgeAsDeal(kind: PriceKind): boolean {
  return kind === "live" || kind === "cached" || kind === "typical";
}

/** First paint must not wait on Duffel. Estimates (labeled) fill blanks. */
export function shouldBlockDealsOnLivePrices(): boolean {
  return false;
}

export function worldwideSearchAllowed(): boolean {
  return true;
}

export function flexAnyMonthAllowed(): boolean {
  return true;
}
