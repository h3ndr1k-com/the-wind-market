import { KiteSpot, KiteLocation, HourlyWind, RankedSpot, RankedLocation, UserLocation, SeasonLabel, SixMonthOpportunity, Region } from "@/types";
import { SportMode } from "@/components/providers/sport-mode-provider";
import { DUFFEL_MAX_CONNECTIONS } from "@/lib/flight-connections";
import { SPORT_CONFIG } from "@/lib/sport-config";
import { SPOT_DIRECTIONS } from "@/lib/spot-directions";
import { directionVerdict, directionMultiplier } from "@/lib/direction";
import { regionForCountry } from "@/lib/regions";
import type { Destination, RankedDestination } from "@/lib/destinations";
import { hourFromTime, haversineDistance, clamp, degreesToCardinal, ymdLocal } from "@/lib/utils";
import { formatWindScoreDisplay } from "@/lib/format-wind-score";
import {
  climatologyKiteableDaysPct,
  climatologyRideablePct,
  interpolateAnchors,
} from "@/lib/climatology-pct";

export interface DayForecast {
  date: string; // "YYYY-MM-DD"
  daytime: HourlyWind[]; // daylight; legacy forecasts approximate local hours 8–18
  all: HourlyWind[];
  score: number;
  avgSpeedKts: number;
  peakSpeedKts: number;
  dominantDirection: number;
  kiteableHours: number;
}

function scoreWindSpeed(avgKts: number, sportMode: SportMode = "kite"): number {
  const cfg = SPORT_CONFIG[sportMode] ?? SPORT_CONFIG.kite;
  // Effective wind accounts for gear that pushes riders past raw wind speed
  // (wing foils, windsurf planing gains on a reach). Windsurf itself has no
  // bonus — planing helps speed but doesn't shift the comfort window.
  const effectiveKts = avgKts + cfg.effectiveBonusKts;
  // Windsurf tolerates strong wind much better than kite — scale the drop-off.
  const tolerance = cfg.highTolerance;
  if (effectiveKts < 8) return 0;
  if (effectiveKts < 12) return 10 + ((effectiveKts - 8) / 4) * 30;
  if (effectiveKts < 15) return 40 + ((effectiveKts - 12) / 3) * 30;
  if (effectiveKts <= 25) return 80 + ((Math.min(effectiveKts, 22) - 15) / 7) * 20;
  if (effectiveKts <= tolerance - 5) return 100 - ((effectiveKts - 25) / (tolerance - 30)) * 20;
  return Math.max(20, 80 - ((effectiveKts - (tolerance - 5)) / 10) * 40);
}

function scoreConsistency(speeds: number[]): number {
  if (speeds.length < 2) return 50;
  const mean = speeds.reduce((a, b) => a + b, 0) / speeds.length;
  const variance = speeds.reduce((sum, s) => sum + (s - mean) ** 2, 0) / speeds.length;
  const stdev = Math.sqrt(variance);
  if (stdev < 3) return 100;
  if (stdev < 6) return 70;
  if (stdev < 10) return 40;
  return 10;
}

function scoreGustFactor(speeds: number[], gusts: number[]): number {
  if (speeds.length === 0) return 50;
  const avgSpeed = speeds.reduce((a, b) => a + b, 0) / speeds.length;
  const avgGust = gusts.reduce((a, b) => a + b, 0) / gusts.length;
  if (avgSpeed === 0) return 10;
  const factor = avgGust / avgSpeed;
  if (factor < 1.2) return 100;
  if (factor < 1.4) return 70;
  if (factor < 1.6) return 40;
  return 10;
}

function dominantDirection(directions: number[]): number {
  if (directions.length === 0) return 0;
  // Average direction using circular mean
  let sinSum = 0;
  let cosSum = 0;
  for (const d of directions) {
    sinSum += Math.sin((d * Math.PI) / 180);
    cosSum += Math.cos((d * Math.PI) / 180);
  }
  let avg = (Math.atan2(sinSum, cosSum) * 180) / Math.PI;
  if (avg < 0) avg += 360;
  return Math.round(avg);
}

export function scoreWind(hourly: HourlyWind[], sportMode: SportMode = "kite"): {
  score: number;
  avgSpeedKts: number;
  peakSpeedKts: number;
  dominantDirection: number;
} {
  if (hourly.length === 0) {
    return { score: 0, avgSpeedKts: 0, peakSpeedKts: 0, dominantDirection: 0 };
  }

  const speeds = hourly.map((h) => h.windSpeedKts);
  const gusts = hourly.map((h) => h.gustSpeedKts);
  const directions = hourly.map((h) => h.windDirectionDeg);

  const avgSpeed = speeds.reduce((a, b) => a + b, 0) / speeds.length;
  const peakSpeed = Math.max(...speeds);

  const speedScore = scoreWindSpeed(avgSpeed, sportMode);
  const consistencyScore = scoreConsistency(speeds);
  const gustScore = scoreGustFactor(speeds, gusts);

  const score = clamp(
    speedScore * 0.5 + consistencyScore * 0.3 + gustScore * 0.2,
    0,
    100
  );

  return {
    score: Math.round(score),
    avgSpeedKts: Math.round(avgSpeed * 10) / 10,
    peakSpeedKts: Math.round(peakSpeed * 10) / 10,
    dominantDirection: dominantDirection(directions),
  };
}

export function scoreProximity(
  spot: KiteSpot,
  userLocation: UserLocation | null
): number {
  if (!userLocation) return 50;
  const dist = haversineDistance(
    userLocation.lat, userLocation.lon,
    spot.lat, spot.lon
  );
  if (dist < 500) return 100;
  if (dist < 2000) return 100 - ((dist - 500) / 1500) * 40;
  if (dist < 5000) return 60 - ((dist - 2000) / 3000) * 30;
  if (dist < 10000) return 30 - ((dist - 5000) / 5000) * 20;
  return 5;
}

function filterDaytimeHours(hourly: HourlyWind[], targetDate: Date | null): HourlyWind[] {
  if (targetDate) {
    // If target is beyond the 16-day forecast horizon, fall back to using the
    // full forecast window as a statistical proxy ("what's this spot usually
    // like?") rather than filtering to a date with no data.
    const now = new Date();
    const horizonMs = 16 * 24 * 60 * 60 * 1000;
    if (targetDate.getTime() - now.getTime() > horizonMs) {
      return hourly.filter(isDaylightHour);
    }

    const dateStr = targetDate.toISOString().split("T")[0];
    return hourly.filter((h) => {
      return h.time.startsWith(dateStr) && isDaylightHour(h);
    });
  }
  // "Right now" mode: today + next two days at the spot's local time,
  // daytime hours only. `h.time` is spot-local (timezone=auto in wind-api.ts),
  // so we slice by position (Open-Meteo returns today 00:00 onward) and filter
  // by the local hour parsed from the string.
  return hourly.slice(0, 72).filter(isDaylightHour);
}

/** @deprecated Prefer real daylight hours; kept for climatology synth / charts. */
export const RIDING_DAY_HOURS = 8;

export function isDaylightHour(hour: HourlyWind): boolean {
  if (hour.isDay != null) return hour.isDay;
  const localHour = hourFromTime(hour.time);
  return localHour >= 8 && localHour <= 18;
}

/**
 * Trip ride % = kiteable daylight hours / total daylight hours over the
 * whole forecast window. No per-day 8h cap — a short winter day that is
 * fully windy scores 100%; excess windy hours on a long summer day still
 * count against a larger daylight denominator.
 */
export function summarizeRidingTime(
  forecast: HourlyWind[],
  minWindKts: number = 12,
  spotId?: string,
): {
  rideableHours: number;
  dayCount: number;
  daylightHours: number;
  rideableHoursPct: number;
  estimatedDaylight: boolean;
} {
  const days = new Set<string>();
  let daylightHours = 0;
  let rideableHours = 0;
  for (const hour of forecast) {
    days.add(hour.time.split("T")[0]);
    if (!isDaylightHour(hour)) continue;
    daylightHours += 1;
    if (isHourKiteableAt(hour, minWindKts, spotId)) {
      rideableHours += 1;
    }
  }
  return {
    rideableHours,
    dayCount: days.size,
    daylightHours,
    rideableHoursPct: daylightHours > 0
      ? Math.round((rideableHours / daylightHours) * 100)
      : 0,
    estimatedDaylight: forecast.some((hour) => hour.isDay == null),
  };
}

export function groupForecastByDay(
  hourly: HourlyWind[],
  sportMode: SportMode = "kite",
  spotId?: string,
  minWindKts: number = SPORT_CONFIG[sportMode].minKts,
): DayForecast[] {
  const dayMap = new Map<string, HourlyWind[]>();

  for (const h of hourly) {
    const date = h.time.split("T")[0];
    if (!dayMap.has(date)) dayMap.set(date, []);
    dayMap.get(date)!.push(h);
  }

  return Array.from(dayMap.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([date, all]) => {
      const daytime = all.filter(isDaylightHour);
      const source = daytime.length > 0 ? daytime : all;
      const wind = scoreWind(source, sportMode);
      const kiteableHours = daytime.filter((h) =>
        isHourKiteableAt(h, minWindKts, spotId),
      ).length;
      return { date, daytime, all, kiteableHours, ...wind };
    });
}

/** Spot-detail + homepage Trending share this 7-day avg / 14-day value math. */
export function summarizeSpotPageWind(
  hourly: HourlyWind[],
  sportMode: SportMode = "kite",
  minWindKts: number = 12,
  spotId?: string,
): {
  avgWindSpeedKts: number;
  peakWindSpeedKts: number;
  dominantDirection: number;
  rideableHoursPct: number;
  kiteableDays: number;
  totalDays: number;
  kiteableDaysPct: number;
  windValueStars: number;
} {
  const days = groupForecastByDay(hourly, sportMode, spotId, minWindKts);
  const recentDays = days.slice(0, 7);
  const speeds = recentDays.map((d) => d.avgSpeedKts);
  const meanSpeed =
    speeds.length > 0 ? speeds.reduce((a, b) => a + b, 0) / speeds.length : 0;
  const peakSpeed = speeds.length > 0 ? Math.max(...speeds) : 0;

  const recentHourly = recentDays.flatMap((d) =>
    d.daytime.length > 0 ? d.daytime : d.all,
  );
  const wind = scoreWind(recentHourly, sportMode);

  const ridingPct = summarizeRidingTime(hourly, minWindKts, spotId).rideableHoursPct;

  // Day counts stay for "N of M days" copy; the % metric is daylight-hour
  // coverage for the whole period (same definition as deals ridePct).
  const kiteableDays = days.filter((d) =>
    spotId
      ? isDayKiteableAt(d, spotId, minWindKts)
      : isDayKiteable(d, minWindKts),
  ).length;
  const totalDays = days.length;
  const kiteableDaysPct = ridingPct;

  const { stars } = calculateWindValueScore({
    avgWindKts: meanSpeed,
    rideableHoursPct: ridingPct,
    kiteableDaysPct,
  });

  return {
    avgWindSpeedKts: meanSpeed,
    peakWindSpeedKts: peakSpeed,
    dominantDirection: wind.dominantDirection,
    rideableHoursPct: ridingPct,
    kiteableDays,
    totalDays,
    kiteableDaysPct,
    windValueStars: stars,
  };
}

/**
 * A "kiteable day" (per user decision: option B) requires at least
 * MIN_KITEABLE_HOURS daytime hours at or above the wind threshold.
 * Rationale: you don't fly somewhere for a one-hour gust — you need
 * a real session window.
 */
export const MIN_KITEABLE_HOURS = 3;

/**
 * Kiteable-days % → 1★ floor threshold. Used by /deals filter and spot
 * detail "is this a real kite spot at all" check. 30% is roughly:
 *   - Live (forecast): 4 of 14 days kiteable (one weekend's worth)
 *   - Climatology: 3 windy daylight hours / day (one decent session/day)
 */
export const KITEABLE_MIN_PCT = 30;

/**
 * Maps a kiteable-percentage to a 0–5 star rating.
 *
 * Live % = kiteable daylight hours / total daylight hours on the trip
 * (threshold from rider preference / sport baseline). Same curve for
 * climatology synth that already expresses hours as a %-of-day.
 *
 * Anchors:
 *   - 30% → 1 star  (minimum interesting)
 *   - 70% → 5 stars (Epic — most daylight hours rideable)
 *
 * Linear between, clamped to [0, 5].
 */
export function ratingFromKiteablePct(pct: number): number {
  const LOW = 30;
  const HIGH = 70;
  const stars = 1 + ((pct - LOW) / (HIGH - LOW)) * 4;
  return Math.max(0, Math.min(5, stars));
}

export function isDayKiteable(day: DayForecast, minWindKts: number): boolean {
  const qualifyingHours = day.daytime.filter((h) =>
    isHourKiteableAt(h, minWindKts),
  ).length;
  return qualifyingHours >= MIN_KITEABLE_HOURS;
}

/**
 * One daytime hour is kiteable when speed, gust shape, and (when we know the
 * beach orientation) wind direction all check out. Offshore hours never count
 * even if they are screaming — the rider would be blown out to sea.
 * Missing direction data stays speed-only so OSM imports are not punished.
 */
export function isHourKiteableAt(
  hour: HourlyWind,
  minWindKts: number,
  spotId?: string,
): boolean {
  if (hour.windSpeedKts < minWindKts) return false;
  if (
    hour.windSpeedKts > 0 &&
    hour.gustSpeedKts / hour.windSpeedKts > MAX_GUST_RATIO
  ) {
    return false;
  }
  if (!spotId) return true;
  const dir = SPOT_DIRECTIONS[spotId];
  if (!dir || !dir.usableDirections || dir.usableDirections.length === 0) {
    return true;
  }
  const verdict = directionVerdict(
    {
      usableDirections: dir.usableDirections,
      shoreNormalDeg: dir.shoreNormalDeg,
    },
    hour.windDirectionDeg,
  );
  return verdict !== "offshore";
}

/**
 * Direction-aware version. Counts hours that are actually rideable at this
 * beach (onshore or side-shore), not hours that are merely windy. A day with
 * plenty of offshore wind is NOT kiteable.
 */
export function isDayKiteableAt(
  day: DayForecast,
  spotId: string,
  minWindKts: number
): boolean {
  const qualifyingHours = day.daytime.filter((h) =>
    isHourKiteableAt(h, minWindKts, spotId),
  ).length;
  return qualifyingHours >= MIN_KITEABLE_HOURS;
}

/**
 * Spot-level wind score multiplier based on today's dominant direction at the
 * spot. Used to penalize a spot in ranking when the wind is blowing offshore.
 * Returns 1.0 when we have no direction data (neutral — don't punish new OSM
 * spots for missing curation).
 */
export function spotDirectionMultiplier(
  spotId: string,
  dominantWindDeg: number
): number {
  const dir = SPOT_DIRECTIONS[spotId];
  if (!dir) return 1.0;
  // Low-confidence (inland lakes, flagged lagoons) don't get penalized — the
  // data might be wrong. UI still shows the warning; scoring stays neutral.
  if (dir.confidence === "low" || dir.confidence === "unknown") return 1.0;
  const verdict = directionVerdict(
    { usableDirections: dir.usableDirections, shoreNormalDeg: dir.shoreNormalDeg },
    dominantWindDeg
  );
  return directionMultiplier(verdict);
}

/**
 * Ranks spots over a multi-day trip window (flex or fixed dates).
 * Always returns every spot — callers shouldn't hard-filter by wind.
 * Instead, `kiteableDaysPct` lets the UI grade the spot honestly
 * (e.g. "only 1 of 14 days ≥ 20 kts → 1 star + explanation").
 */
export function rankSpotsForWindow(
  spots: KiteSpot[],
  forecasts: Map<string, HourlyWind[]>,
  startDate: Date,
  endDate: Date,
  userLocation: UserLocation | null,
  minWindKts: number,
  sportMode: SportMode = "kite"
): RankedSpot[] {
  // ymdLocal, not toISOString: callers pass local-midnight Dates (e.g.
  // `new Date("2026-08-01T00:00:00")`). toISOString shifts those to the
  // previous UTC day for every UTC+ user, clipping the wind window one day
  // off the trip the user actually picked. Same bug class the price-cache
  // keys already fixed (see tz-window-keys.test.ts).
  const startStr = ymdLocal(startDate);
  const endStr = ymdLocal(endDate);

  const ranked = spots.map((spot) => {
    const allHourly = forecasts.get(spot.id) || [];
    // Clip hourly data to the trip window (inclusive on both ends).
    const windowHourly = allHourly.filter((h) => {
      const d = h.time.split("T")[0];
      return d >= startStr && d <= endStr;
    });

    const days = groupForecastByDay(windowHourly, sportMode, spot.id, minWindKts);
    // Day counts for UI; trip % = daylight kiteable hours / daylight hours.
    const kiteableDays = days.filter((d) => isDayKiteableAt(d, spot.id, minWindKts)).length;
    const totalDays = days.length;
    const kiteableDaysPct = kiteableHoursPct(windowHourly, minWindKts, spot.id);

    const wind = scoreWind(windowHourly, sportMode);
    // Penalize offshore dominant direction — drops the wind score when this
    // spot's land orientation makes the wind unusable.
    const dirMult = spotDirectionMultiplier(spot.id, wind.dominantDirection);
    const adjustedWindScore = Math.round(wind.score * dirMult);
    const proximity = scoreProximity(spot, userLocation);
    const composite = Math.round(adjustedWindScore * 0.75 + proximity * 0.25);

    // Distance decay so a globally-windy spot (Aruba's 100% kiteable trade
    // winds) doesn't outrank a regional pick (Byron Bay from Sydney) for
    // origins far from the Caribbean. exp(-d/5000) gives:
    //   0 km   → 1.00  (no penalty)
    //   1500 km → 0.74 (Sydney → NZ)
    //   3000 km → 0.55 (Sydney → SE Asia)
    //   5000 km → 0.37
    //   10000 km → 0.135
    //   15000 km → 0.05 (Sydney → Caribbean — drops Aruba's 100% to ~5)
    // Exceptional far destinations can still surface — a 100% kiteable spot
    // 5000 km away (tripScore 37) beats a 20% local one (tripScore 20).
    const distanceMult = userLocation
      ? Math.exp(
          -haversineDistance(userLocation.lat, userLocation.lon, spot.lat, spot.lon) / DISTANCE_DECAY_KM,
        )
      : 1;
    const tripScore = kiteableDaysPct * distanceMult;

    return {
      spot,
      windScore: adjustedWindScore,
      proximityScore: proximity,
      compositeScore: composite,
      avgWindSpeedKts: wind.avgSpeedKts,
      peakWindSpeedKts: wind.peakSpeedKts,
      dominantDirection: wind.dominantDirection,
      forecast: windowHourly,
      kiteableDays,
      totalDays,
      kiteableDaysPct,
      tripScore,
      minWindKts,
    };
  });

  // Sort by tripScore (kiteable % × distance decay) first — the user's real
  // question is "where can I reliably kite that I can actually get to?"
  // Falls back to plain kiteable % when no userLocation. Tiebreak on
  // compositeScore (wind+proximity blend) for stability.
  return ranked.sort((a, b) => {
    const aScore = a.tripScore ?? a.kiteableDaysPct ?? 0;
    const bScore = b.tripScore ?? b.kiteableDaysPct ?? 0;
    if (aScore !== bScore) return bScore - aScore;
    return b.compositeScore - a.compositeScore;
  });
}

/**
 * Below this mean daytime air temperature a trip counts as "cold" (wetsuit /
 * drysuit, short days). Cold trips rank below warm ones on /deals.
 */
export const COLD_TRIP_C = 18;

/**
 * Typical mean daytime (9–18 local) air temperature for a spot-month, °C.
 * Uses measured ERA5 `meanAirTempCByMonth` when the spot has it; otherwise a
 * latitude/season ESTIMATE: ~27 °C in the tropics, cooler with latitude, with
 * a hemisphere-aware seasonal swing (capped for coastal spots). Crude — it
 * only has to separate "Sylt in December" (~5 °C) from "Popoyo" (~30 °C) —
 * and is replaced spot by spot as refresh_climatology_from_ts.py runs.
 */
export function typicalAirTempC(spot: KiteSpot, monthZeroIndex: number): number {
  const measured = spot.meanAirTempCByMonth?.[monthZeroIndex];
  if (typeof measured === "number" && Number.isFinite(measured)) return measured;
  const absLat = Math.abs(spot.lat);
  const annualMean = 27 - 0.45 * Math.max(0, absLat - 18);
  const amplitude = Math.min(8, 0.3 * Math.max(0, absLat - 15));
  const warmestMonth = spot.lat >= 0 ? 6 : 0; // July north, January south
  const seasonal = Math.cos((2 * Math.PI * (monthZeroIndex - warmestMonth)) / 12);
  const DAYTIME_OFFSET = 3;
  return Math.round((annualMean + amplitude * seasonal + DAYTIME_OFFSET) * 10) / 10;
}

/** Mean daytime (9–18 local) forecast temperature per date, from hourly data. */
function forecastDayTempsC(hourly: HourlyWind[]): Map<string, number> {
  const sums = new Map<string, { t: number; n: number }>();
  for (const h of hourly) {
    if (typeof h.temperatureC !== "number") continue;
    const hour = Number(h.time.slice(11, 13));
    if (hour < 9 || hour > 18) continue;
    const day = h.time.slice(0, 10);
    const e = sums.get(day) ?? { t: 0, n: 0 };
    e.t += h.temperatureC;
    e.n++;
    sums.set(day, e);
  }
  return new Map([...sums].map(([d, { t, n }]) => [d, t / n]));
}

function tripDates(windowStart: Date, windowEnd: Date): string[] {
  const dates: string[] = [];
  const d = new Date(windowStart);
  d.setHours(0, 0, 0, 0);
  const end = new Date(windowEnd);
  end.setHours(0, 0, 0, 0);
  while (d <= end) {
    dates.push(ymdLocal(d));
    d.setDate(d.getDate() + 1);
  }
  return dates;
}

/**
 * Day-weighted trip air temperature: forecast daytime mean where the live
 * forecast covers a day, typical temperature for that day's month otherwise.
 */
export function tripAirTempC(
  spot: KiteSpot,
  forecast: HourlyWind[],
  windowStart: Date,
  windowEnd: Date,
): number {
  const live = forecastDayTempsC(forecast);
  const dates = tripDates(windowStart, windowEnd);
  if (dates.length === 0) return typicalAirTempC(spot, windowStart.getMonth());
  let sum = 0;
  for (const ymd of dates) {
    sum += live.get(ymd) ?? typicalAirTempC(spot, Number(ymd.slice(5, 7)) - 1);
  }
  return Math.round((sum / dates.length) * 10) / 10;
}

export function isColdTrip(r: RankedSpot): boolean {
  return typeof r.tripAirTempC === "number" && r.tripAirTempC < COLD_TRIP_C;
}

/**
 * Fill the part of a trip past the live forecast with typical (climatology)
 * wind, so a trip that starts inside the 14-day forecast but ends after it is
 * ranked on the WHOLE trip — not only on the 3–4 forecast days it overlaps.
 *
 * `ranked` comes from rankSpotsForWindow for the same window, so each
 * `r.forecast` is already clipped to it: the covered dates are read from the
 * data itself (timezone-safe — Open-Meteo returns local spot time). Every
 * other date in [windowStart, windowEnd] gets that date's month climatology.
 *
 * Approximation (documented, conservative): live % counts daylight hours at
 * the rider threshold (default 12 kt); climatology counts hours ≥ 15 kt in a
 * 10 h day, so typical days read slightly lower than an equal live day.
 * Spots without climatology for a month rank on their forecast days only.
 */
export function blendForecastWithClimatology(
  ranked: RankedSpot[],
  windowStart: Date,
  windowEnd: Date,
  userLocation: UserLocation | null,
): RankedSpot[] {
  const dates = tripDates(windowStart, windowEnd);

  const blended = ranked.map((raw) => {
    const r: RankedSpot = {
      ...raw,
      tripAirTempC: tripAirTempC(raw.spot, raw.forecast, windowStart, windowEnd),
    };
    const covered = new Set(r.forecast.map((h) => h.time.slice(0, 10)));
    const forecastDays = Math.min(covered.size, dates.length);
    let typicalDays = 0;
    let typicalPctSum = 0;
    let typicalKtsSum = 0;
    let typicalKtsDays = 0;
    for (const ymd of dates) {
      if (covered.has(ymd)) continue;
      const monthIdx = Number(ymd.slice(5, 7)) - 1;
      const hours = r.spot.kiteableHoursByMonth?.[monthIdx];
      if (typeof hours !== "number" || !Number.isFinite(hours)) continue;
      // Zero hours is real data ("never windy"), an implausible cell is not.
      if (hours > 0 && !isPlausibleKiteableHours(hours, r.spot.lat, monthIdx)) continue;
      typicalDays++;
      typicalPctSum += climatologyRideablePct(hours);
      const kts = climatologyMeanKts(r.spot, monthIdx);
      if (kts != null) {
        typicalKtsSum += kts;
        typicalKtsDays++;
      }
    }
    if (typicalDays === 0) return r;

    const totalDays = forecastDays + typicalDays;
    const livePct = r.kiteableDaysPct ?? 0;
    const kiteableDaysPct = Math.round(
      (livePct * forecastDays + typicalPctSum) / totalDays,
    );
    const liveKtsDays = forecastDays > 0 && r.avgWindSpeedKts > 0 ? forecastDays : 0;
    const ktsDays = liveKtsDays + typicalKtsDays;
    const avgWindSpeedKts =
      ktsDays > 0
        ? Math.round(((r.avgWindSpeedKts * liveKtsDays + typicalKtsSum) / ktsDays) * 10) / 10
        : r.avgWindSpeedKts;
    const distanceMult = userLocation
      ? Math.exp(
          -haversineDistance(userLocation.lat, userLocation.lon, r.spot.lat, r.spot.lon) /
            DISTANCE_DECAY_KM,
        )
      : 1;
    return {
      ...r,
      totalDays,
      typicalDays,
      kiteableDaysPct,
      avgWindSpeedKts,
      tripScore: kiteableDaysPct * distanceMult,
    };
  });

  return blended.sort((a, b) => {
    const aScore = a.tripScore ?? a.kiteableDaysPct ?? 0;
    const bScore = b.tripScore ?? b.kiteableDaysPct ?? 0;
    if (aScore !== bScore) return bScore - aScore;
    return b.compositeScore - a.compositeScore;
  });
}

export function rankSpots(
  spots: KiteSpot[],
  forecasts: Map<string, HourlyWind[]>,
  targetDate: Date | null,
  userLocation: UserLocation | null,
  sportMode: SportMode = "kite"
): RankedSpot[] {
  const ranked = spots.map((spot) => {
    const allHourly = forecasts.get(spot.id) || [];
    const filtered = filterDaytimeHours(allHourly, targetDate);
    const wind = scoreWind(filtered, sportMode);
    const dirMult = spotDirectionMultiplier(spot.id, wind.dominantDirection);
    const adjustedWindScore = Math.round(wind.score * dirMult);
    const proximity = scoreProximity(spot, userLocation);
    const composite = Math.round(adjustedWindScore * 0.75 + proximity * 0.25);

    return {
      spot,
      windScore: adjustedWindScore,
      proximityScore: proximity,
      compositeScore: composite,
      avgWindSpeedKts: wind.avgSpeedKts,
      peakWindSpeedKts: wind.peakSpeedKts,
      dominantDirection: wind.dominantDirection,
      forecast: filtered,
    };
  });

  return ranked.sort((a, b) => b.compositeScore - a.compositeScore);
}

export function rankLocations(
  locations: KiteLocation[],
  spotsByLocation: Map<string, KiteSpot[]>,
  forecasts: Map<string, HourlyWind[]>,
  targetDate: Date | null,
  userLocation: UserLocation | null,
  sportMode: SportMode = "kite"
): RankedLocation[] {
  const ranked = locations.map((location) => {
    const spots = spotsByLocation.get(location.slug) || [];
    const rankedSpots = rankSpots(spots, forecasts, targetDate, userLocation, sportMode);
    const bestSpot = rankedSpots[0] ?? {
      spot: spots[0],
      windScore: 0,
      proximityScore: 50,
      compositeScore: 0,
      avgWindSpeedKts: 0,
      peakWindSpeedKts: 0,
      dominantDirection: 0,
      forecast: [],
    };

    return {
      location,
      bestSpot,
      spotCount: spots.length,
      avgWindSpeedKts: bestSpot.avgWindSpeedKts,
      compositeScore: bestSpot.compositeScore,
    };
  });

  return ranked.sort((a, b) => b.compositeScore - a.compositeScore);
}

const MONTH_NAMES = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

export function scoreSeasonalMonth(
  spot: KiteSpot,
  month: number // 1-12
): { score: number; label: SeasonLabel } {
  if (spot.bestMonths.includes(month)) {
    return { score: 85, label: "Prime" };
  }
  const prev = month === 1 ? 12 : month - 1;
  const next = month === 12 ? 1 : month + 1;
  if (spot.bestMonths.includes(prev) || spot.bestMonths.includes(next)) {
    return { score: 50, label: "Shoulder" };
  }
  return { score: 15, label: "Off Season" };
}

/**
 * Pre-filter step in the wind+flight ranking pipeline. Returns only spots
 * whose `bestMonths` overlaps the requested window. Used BEFORE fetching
 * live forecasts — caps Open-Meteo call volume by ~3x for a typical
 * single-month query and dramatically narrows the Amadeus candidate pool.
 *
 * Pipeline: prefilterByMonth → live forecasts → rank top 30 → flight prices
 *           → final top 10.
 *
 * `monthsWindow` is 1-indexed (1=Jan..12=Dec). A spot passes if any of its
 * bestMonths falls inside the window. Spots with empty bestMonths are
 * excluded — climatology is treated as required, not decorative.
 */
export function prefilterByMonth(spots: KiteSpot[], monthsWindow: number[]): KiteSpot[] {
  if (monthsWindow.length === 0) return spots;
  const window = new Set(monthsWindow);
  return spots.filter((s) => s.bestMonths.some((m) => window.has(m)));
}

/**
 * Climatology-first ranker. Pure function — no API calls, runs in <5ms for
 * the full 416-spot dataset.
 *
 * Sort key: prefers `kiteableHoursByMonth[m-1]` (avg hours/day with wind ≥ 15
 * kts, 5-yr Open-Meteo scrape) when present, falls back to `meanWindKtsByMonth
 * [m-1]` (legacy mean daytime kt) otherwise. The hours field is the better
 * signal ("can I actually kite there?") but isn't populated for all spots yet —
 * falling back keeps rankings sensible during rollout.
 *
 * `region` (optional) filters before ranking using `regionForCountry`. Pass
 * `null` or omit to include all regions.
 *
 * Spots without ANY climatology field are pushed to the back. Same policy as
 * `prefilterByMonth`: missing climatology = "unknown, deprioritize".
 *
 * `_sportMode` is accepted for forward-compatibility. Today the threshold
 * (15 kts in the underlying compute) is kite-tuned; per-sport climatology
 * arrays are deferred. TODO: add wing/windsurf variants and switch here.
 */
export function rankSpotsByClimatology(
  spots: KiteSpot[],
  month: number,
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  _sportMode: SportMode = "kite",
  region: Region | null = null,
): KiteSpot[] {
  const idx = month - 1;
  const pool = region
    ? spots.filter((s) => regionForCountry(s.country) === region)
    : spots;
  const scored = pool.map((s) => ({
    spot: s,
    // Primary: kiteable hours/day. Secondary: mean kt. -1 when both missing
    // so they sink to the back.
    primary: s.kiteableHoursByMonth?.[idx] ?? -1,
    secondary: s.meanWindKtsByMonth?.[idx] ?? -1,
  }));
  scored.sort((a, b) => {
    if (b.primary !== a.primary) return b.primary - a.primary;
    return b.secondary - a.secondary;
  });
  return scored.map((x) => x.spot);
}

/**
 * Enumerate EVERY qualifying month-window for one spot in the next
 * `monthsAhead` calendar months. Each entry is a candidate trip window
 * (mid-month depart, depart + tripLenDays return) for the same spot.
 *
 * Used by single-spot flex search: when the user picks one spot and
 * "flex" dates, we don't want to return their peak month alone — we
 * want a price-vs-wind matrix across the whole season so the user can
 * pick the trip option that fits their budget and schedule.
 *
 * Returns entries in chronological order (earliest month first). The
 * page-level sort comparator decides whether to display by wind, by
 * price, or by ROI.
 */
export function enumerateMonthOptionsForSpot(
  spot: KiteSpot,
  monthsAhead: number,
  tripLenDays: number,
  minHoursPerDay: number = 1,
  allowedMonthIdxs?: Set<number>,
): SpotBestMonth[] {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const currMonth = today.getMonth();
  const currYear = today.getFullYear();

  const out: SpotBestMonth[] = [];
  const hoursArr = spot.kiteableHoursByMonth;
  if (!hoursArr) return out;

  for (let offset = 0; offset < monthsAhead; offset++) {
    const mIdx = (currMonth + offset) % 12;
    const yr = currYear + Math.floor((currMonth + offset) / 12);
    // Flex-mode month filter from the home-page chip strip. Undefined =
    // "Any" (no narrowing). Applied BEFORE the hours/plausibility gates
    // so disallowed months don't burn cycles on climatology lookups.
    if (allowedMonthIdxs && !allowedMonthIdxs.has(mIdx)) continue;
    // Peak-season gate — only surface months that are in this spot's
    // canonical bestMonths list. Without this, marginal off-season scores
    // that scrape past minHoursPerDay would surface the spot during the
    // wrong season (e.g. Cozumel-in-June at 3h/day when its real peak is
    // March at 10h/day). bestMonths is 1-indexed; mIdx is 0-indexed.
    // Empty bestMonths = data missing, fall back to legacy behavior.
    if (spot.bestMonths.length > 0 && !spot.bestMonths.includes(mIdx + 1)) continue;
    const hours = hoursArr[mIdx] ?? 0;
    if (hours < minHoursPerDay) continue;
    // Same plausibility gate as findSpotsBestMonths — single-spot flex
    // shouldn't surface a "Best in July at 10.5h/day" option built on
    // physically-impossible climatology values.
    if (!isPlausibleKiteableHours(hours, spot.lat, mIdx)) continue;

    const depart = new Date(yr, mIdx, 14);
    const ret = new Date(depart);
    ret.setDate(ret.getDate() + tripLenDays);
    const daysAhead = Math.round(
      (depart.getTime() - today.getTime()) / (1000 * 60 * 60 * 24),
    );

    out.push({
      spot,
      monthIdx: mIdx,
      year: yr,
      hoursPerDay: hours,
      monthName: MONTH_NAMES[mIdx],
      departISO: ymdLocal(depart),
      returnISO: ymdLocal(ret),
      daysAhead,
    });
  }

  return out;
}

// Hard ceiling that mirrors MAX_ADVANCE_DAYS in lib/flight-api.ts. Duplicated
// here to keep scoring.ts dep-free; if the upstream ever bumps, update both.
const FLIGHT_API_MAX_ADVANCE_DAYS = 180;

// Minimum booking lead for flex windows. Duffel returns no inventory for thin
// long-haul routes inside ~3-4 weeks (e.g. YUL→BON: no_results at +3/+7/+14,
// works at +30). Flex date pickers must never surface a departure sooner than
// this — an unpriceable window means the cheapest-flight ranking has nothing
// to rank, so every card silently falls back to one Skyscanner deep-link.
// Set to 30 to match the warm-prices cron's X window (today+30) and the
// /deals FLEX default, so the picked weeks also hit the pre-warmed L2 cache.
export const MIN_ADVANCE_DAYS = 30;

export interface WeeklyWindow {
  departISO: string;       // "2026-07-04"
  returnISO: string;       // "2026-07-11"
  monthIdx: number;        // 0-indexed (6 = July)
  year: number;
  hoursPerDay: number;     // climatology hours/day for departISO's month
  monthName: string;       // "July"
  daysAhead: number;       // days from today to depart
}

/**
 * Walk forward week by week from the next Saturday, returning every
 * candidate departure whose month-climatology clears `minHoursPerDay` and
 * passes the daylight-plausibility gate.
 *
 * Why weekly instead of monthly: single-spot flex needs date granularity
 * (which week of July is cheapest?), not just month granularity. The caller
 * fetches a price per window and re-ranks by wind/dollar — see the
 * DateOptimizer component.
 *
 * Bounded by the lower of `maxDays` and the flight API's 180-day horizon —
 * no point surfacing windows we can't price. `minAdvanceDays` pushes the first
 * candidate out past the Duffel inventory floor (see MIN_ADVANCE_DAYS) so flex
 * pickers never surface an unpriceable near-term week.
 */
export function enumerateWeeklyWindowsForSpot(
  spot: KiteSpot,
  maxDays: number,
  tripLenDays: number,
  minHoursPerDay: number = 1,
  allowedMonthIdxs?: Set<number>,
  minAdvanceDays: number = 0,
  stepDays: number = 7,
): WeeklyWindow[] {
  const hoursArr = spot.kiteableHoursByMonth;
  if (!hoursArr) return [];

  const today = new Date();
  today.setHours(0, 0, 0, 0);

  // Start anchor. Weekly stepping (stepDays >= 7, the cron warm-prices path)
  // keeps the Saturday anchor so cached windows line up with the L2 cache.
  // Finer stepping (the flex "cheapest day to fly" scan) walks EVERY day from
  // the booking-lead floor, so the cheapest departure can land on any weekday,
  // not just Saturday.
  let firstDaysAhead: number;
  if (stepDays >= 7) {
    // First Saturday on/after today, then bumped forward in whole weeks until
    // it clears the booking-lead floor. "This Saturday" is too close for a
    // flight purchase; sub-floor weeks have no airline inventory to price.
    const daysToNextSat = ((6 - today.getDay() + 6) % 7) + 1;
    firstDaysAhead = daysToNextSat;
    while (firstDaysAhead < minAdvanceDays) firstDaysAhead += 7;
  } else {
    firstDaysAhead = Math.max(1, minAdvanceDays);
  }
  const effectiveHorizon = Math.min(maxDays, FLIGHT_API_MAX_ADVANCE_DAYS);

  const out: WeeklyWindow[] = [];
  for (
    let daysAhead = firstDaysAhead;
    daysAhead <= effectiveHorizon;
    daysAhead += stepDays
  ) {
    const depart = new Date(today);
    depart.setDate(depart.getDate() + daysAhead);
    const mIdx = depart.getMonth();
    // Month-restricted mode: cheaper to filter before climatology / plausibility
    // gates. Used by the destination page's "Best Windows in [Month]" panel.
    if (allowedMonthIdxs && !allowedMonthIdxs.has(mIdx)) continue;
    const hours = hoursArr[mIdx] ?? 0;
    if (hours < minHoursPerDay) continue;
    if (!isPlausibleKiteableHours(hours, spot.lat, mIdx)) continue;

    const ret = new Date(depart);
    ret.setDate(ret.getDate() + tripLenDays);

    out.push({
      departISO: ymdLocal(depart),
      returnISO: ymdLocal(ret),
      monthIdx: mIdx,
      year: depart.getFullYear(),
      hoursPerDay: hours,
      monthName: MONTH_NAMES[mIdx],
      daysAhead,
    });
  }

  return out.sort((a, b) => b.hoursPerDay - a.hoursPerDay);
}

export const FLEX_MAX_WINDIEST_DAYS = 3;
const FLEX_CANDIDATE_HORIZON_DAYS = 180;
const FLEX_CANDIDATE_FLOOR_DAYS = 2;

// The ≤N candidate trip windows /deals flex prices for a destination's month(s).
// SINGLE SOURCE for both the page and the warm-prices cron so priced-set ===
// warm-set (no cache miss). Weekly (Saturday) step spreads the N windows across
// the month and aligns with the cron's Saturday-anchored warm. Returns [] when
// the month has no bookable in-season window — caller supplies a peak-month
// fallback.
export function flexCandidateWindows(
  spot: KiteSpot,
  monthFilter: Set<number>,
  tripLenDays: number,
  maxWindows: number = FLEX_MAX_WINDIEST_DAYS,
): WeeklyWindow[] {
  return enumerateWeeklyWindowsForSpot(
    spot,
    FLEX_CANDIDATE_HORIZON_DAYS,
    tripLenDays,
    MIN_CLIMATOLOGY_HOURS_PER_DAY,
    monthFilter,
    FLEX_CANDIDATE_FLOOR_DAYS,
    7, // weekly (Saturday) — spread + warm-cron aligned
  ).slice(0, maxWindows);
}

/**
 * Live wind score for ONE specific trip window: the % of the window's days
 * that are kiteable, computed from the actual forecast (not climatology).
 *
 * Returns null when the window isn't covered by the forecast (depart is beyond
 * the ~14-day live horizon, or no hourly data for the spot) — the caller should
 * fall back to climatology for those. This is the "use accurate data when it's
 * within the two-week period, rely on history beyond it" rule, applied per
 * candidate departure day so the cheapest-day picker can weight a real windy
 * stretch over a dead-calm one inside the forecast window.
 */
export function windScoreForWindow(
  hourly: HourlyWind[],
  departISO: string,
  tripLenDays: number,
  spotId: string,
  minWindKts: number,
  sportMode: SportMode = "kite",
): number | null {
  if (hourly.length === 0) return null;
  // Kite days are depart .. depart + (tripLenDays - 1) inclusive; the return day
  // is travel, not a session — so a 7-night trip scores 7 days, not 8.
  const start = new Date(departISO + "T00:00:00");
  const lastDay = new Date(start);
  lastDay.setDate(lastDay.getDate() + Math.max(0, tripLenDays - 1));
  const startStr = departISO;
  const lastStr = ymdLocal(lastDay);

  const windowHourly = hourly.filter((h) => {
    const d = h.time.split("T")[0];
    return d >= startStr && d <= lastStr;
  });
  const days = groupForecastByDay(windowHourly, sportMode, spotId);
  // Require the FULL trip to be covered by live forecast. A window only
  // partially inside the ~14-day horizon would otherwise be scored on 1–2 days
  // and misrepresent the trip — signal "no live data" (null) so the caller uses
  // climatology, per "accurate within two weeks, rely on history beyond it".
  if (days.length < Math.max(1, tripLenDays)) return null;
  return kiteableHoursPct(windowHourly, minWindKts, spotId);
}

/**
 * Per-spot "best month" within a forward-looking horizon. For flex search:
 * instead of pinning every spot to the same week, scan each spot's
 * climatology over the next `monthsAhead` calendar months and pick the
 * month with the highest kiteable hours/day.
 *
 * Returns one entry per spot whose peak month meets `minHoursPerDay`
 * (spots with no plausible season inside the horizon are dropped). The
 * `departISO`/`returnISO` are a first-Saturday-of-month trip window
 * (Sat → Sat+tripLen) — used directly as the flight-price query depart/return.
 *
 * Why first Saturday (not day 14): (a) it's a natural Sat→Sat travel week, and
 * (b) it MATCHES the window the warm-prices cron pre-caches
 * (`firstSaturdayOfMonth` in /api/cron/warm-prices), so the leaderboard hits
 * the warmed L2 cache instead of missing it and cascading to live Duffel
 * calls. The old day-14 matched no warmed window — every result also clustered
 * on "14–21", which read as fake. First-Saturday varies the window per month
 * (Jun 6–13, Jul 4–11, …) so the leaderboard spreads naturally.
 *
 * Tie-break on closer month: kiters book the next opportunity, not five
 * months out. Without this, a spot peaking at 9h in both June and
 * November would arbitrarily flip between them as the year wraps.
 */
export interface SpotBestMonth {
  spot: KiteSpot;
  monthIdx: number;        // 0-indexed (0 = January)
  year: number;
  hoursPerDay: number;     // peak month score
  monthName: string;       // "June"
  departISO: string;       // first Saturday of the month, e.g. "2026-06-06"
  returnISO: string;       // departISO + tripLenDays
  daysAhead: number;       // days from today to depart
}

// First Saturday of (year, monthIdx) that is on or after `today`. Mirrors the
// warm-prices cron's `firstSaturdayOfMonth` for FUTURE months so the displayed
// window lines up with the pre-warmed L2 cache. For the current month (where
// the month's first Saturday may already be past) it walks forward by weeks so
// we never surface a departure in the past.
function firstSaturdayOnOrAfter(year: number, monthIdx: number, today: Date): Date {
  const d = new Date(year, monthIdx, 1);
  d.setHours(0, 0, 0, 0);
  const offset = (6 - d.getDay() + 7) % 7; // 6 = Saturday
  d.setDate(1 + offset);
  while (d < today) d.setDate(d.getDate() + 7);
  return d;
}

// Every Saturday in (year, monthIdx) on or after `today`, each paired with a
// return `tripLenDays` later. Element [0] equals firstSaturdayOnOrAfter (the
// window findSpotsBestMonths + the warm-prices cron pre-warm), so the first
// candidate always hits the L2 cache; later Saturdays fan out from there.
export function saturdayWindowsInMonth(
  year: number,
  monthIdx: number,
  tripLenDays: number,
  today: Date,
): Array<{ departISO: string; returnISO: string }> {
  const out: Array<{ departISO: string; returnISO: string }> = [];
  const d = firstSaturdayOnOrAfter(year, monthIdx, today);
  while (d.getFullYear() === year && d.getMonth() === monthIdx) {
    const ret = new Date(d);
    ret.setDate(ret.getDate() + tripLenDays);
    out.push({
      departISO: ymdLocal(d),
      returnISO: ymdLocal(ret),
    });
    d.setDate(d.getDate() + 7);
  }
  return out;
}

/**
 * Astronomical daylight hours at a given latitude × month (closed-form,
 * mid-month). Returns 0 (polar night) or 24 (polar day) at extremes.
 * Used by `isPlausibleKiteableHours` to detect corrupted climatology data.
 */
export function daylightHoursAt(latitudeDeg: number, monthZeroIndex: number): number {
  const dayOfYear = monthZeroIndex * 30.5 + 15;
  const declRad = (23.44 * Math.PI / 180) * Math.sin((2 * Math.PI * (dayOfYear - 80)) / 365);
  const latRad = (latitudeDeg * Math.PI) / 180;
  const cosH = -Math.tan(latRad) * Math.tan(declRad);
  if (cosH >= 1) return 0;
  if (cosH <= -1) return 24;
  return (2 * Math.acos(cosH) * 12) / Math.PI;
}

// The upstream refresh_climatology_from_ts.py iterates hours 9–18 local time
// (10 hourly samples) and divides by days-in-month. So the theoretical max
// from that script is 10.0 h/day. Anything above is impossible — either a
// UTC vs local-time bug shifted in extra hours, or the pipeline double-counted.
const KITE_WINDOW_MAX_HOURS = 10;

/**
 * Plausibility check for a `kiteableHoursByMonth` cell. Returns false when
 * the value exceeds either:
 *   - 95% of astronomical daylight (catches Denmark-Oct-class winter bugs
 *     where days are short but climatology claims "every hour windy")
 *   - 95% of the script's 10-hour window (catches Netherlands-Jul-class
 *     summer bugs where daylight is plenty but the kiting window is still
 *     capped at 10h, yet climatology shows 10.5+)
 * Both ceilings apply — whichever is tighter wins.
 */
export function isPlausibleKiteableHours(
  hours: number,
  latitudeDeg: number,
  monthZeroIndex: number,
): boolean {
  if (!Number.isFinite(hours) || hours <= 0) return false;
  const cap = Math.min(daylightHoursAt(latitudeDeg, monthZeroIndex), KITE_WINDOW_MAX_HOURS);
  return hours <= cap * 0.95;
}

// Minimum avg kiteable hours/day for a spot to count as "in season" for a
// month. The /deals flex gate (findSpotsBestMonths) and the home climatology
// explorer both key off this, so a country surfaced in the explorer for a
// month is guaranteed to have ≥1 spot that survives /deals — no "0
// destinations" dead-end.
export const MIN_CLIMATOLOGY_HOURS_PER_DAY = 2;

// Hours/day ≥ 15 kt → typical mean daytime wind (kts), for spots that only
// carry measured hours (no meanWindKtsByMonth). Anchors are the medians of
// ~1,400 spot-months that carry BOTH measured ERA5 hours and logged means
// (scripts/refresh_climatology_from_ts.py output). The old `10 + 0.9·h`
// guess read a calm 0.4 h/day month as ~10 kt; the measured median is ~7 kt.
const HOURS_TO_MEAN_KTS: ReadonlyArray<readonly [number, number]> = [
  [0, 6],
  [0.5, 8],
  [1, 9.5],
  [2, 11],
  [3, 12.3],
  [4, 13.3],
  [5, 14.3],
  [6, 15.3],
  [7, 16.2],
  [8, 17.2],
  [9, 18],
];

/** Representative monthly mean wind (kts) from climatology arrays. */
export function climatologyMeanKts(spot: KiteSpot, monthZeroIndex: number): number | null {
  const m = spot.meanWindKtsByMonth?.[monthZeroIndex];
  if (m != null && Number.isFinite(m)) return m;
  const k = spot.kiteableHoursByMonth?.[monthZeroIndex];
  if (k != null && Number.isFinite(k)) {
    return Math.round(interpolateAnchors(Math.max(0, k), HOURS_TO_MEAN_KTS) * 10) / 10;
  }
  return null;
}

/**
 * Wind Value Score for a spot-month from climatology alone — the ONE formula
 * behind the homepage trending snapshot (scripts/build-trending-snapshot.mjs)
 * and the spot page's beyond-forecast rating, so both read the same stars.
 * Hours/day → estimated kiteable-days % (consistency), mean kts → strength.
 * Null when the month has no hours or no usable wind.
 */
export function climatologyWindValueScore(
  spot: KiteSpot,
  monthZeroIndex: number,
  estimatedFlightCost?: number | null,
): (WindValueScore & { hoursPerDay: number; meanWindKts: number }) | null {
  const hoursPerDay = spot.kiteableHoursByMonth?.[monthZeroIndex];
  if (hoursPerDay == null || !Number.isFinite(hoursPerDay)) return null;
  const meanWindKts = climatologyMeanKts(spot, monthZeroIndex);
  if (meanWindKts == null) return null;
  const score = calculateWindValueScore({
    avgWindKts: meanWindKts,
    rideableHoursPct: climatologyRideablePct(hoursPerDay),
    kiteableDaysPct: climatologyKiteableDaysPct(hoursPerDay),
    estimatedFlightCost,
  });
  return { ...score, hoursPerDay, meanWindKts };
}

// Single source of truth for "is this spot kiteable in this month per
// climatology?" — mirrors the per-month gate inside findSpotsBestMonths so
// the /deals flex pool and the home explorer surface the exact same set.
// Three conditions, all required (monthZeroIndex = 0..11):
//   1. Peak-season: the month is in the spot's curated bestMonths (when set).
//      Drops winter-peak spots from a summer search even if their off-season
//      climatology scrapes past the hours floor (e.g. Cape Verde in May).
//   2. Threshold: avg kiteable hours/day ≥ minHoursPerDay.
//   3. Plausibility: rejects corrupted climatology cells (hours > daylight).
export function isClimatologyKiteable(
  spot: KiteSpot,
  monthZeroIndex: number,
  minHoursPerDay: number = MIN_CLIMATOLOGY_HOURS_PER_DAY,
  respectBestMonths = true,
): boolean {
  if (
    respectBestMonths &&
    spot.bestMonths.length > 0 &&
    !spot.bestMonths.includes(monthZeroIndex + 1)
  ) {
    return false;
  }
  const hours = spot.kiteableHoursByMonth?.[monthZeroIndex];
  if (typeof hours !== "number") return false;
  return (
    hours >= minHoursPerDay &&
    isPlausibleKiteableHours(hours, spot.lat, monthZeroIndex)
  );
}

export function findSpotsBestMonths(
  spots: KiteSpot[],
  monthsAhead: number,
  tripLenDays: number,
  minHoursPerDay: number = 2,
  allowedMonthIdxs?: Set<number>,
  respectBestMonths = true,
): SpotBestMonth[] {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const currMonth = today.getMonth();
  const currYear = today.getFullYear();

  const out: SpotBestMonth[] = [];
  for (const spot of spots) {
    const hoursArr = spot.kiteableHoursByMonth;
    if (!hoursArr) continue;

    let bestIdx = -1;
    let bestYear = currYear;
    let bestScore = -1;
    let bestOffset = Infinity;
    for (let offset = 0; offset < monthsAhead; offset++) {
      const mIdx = (currMonth + offset) % 12;
      const yr = currYear + Math.floor((currMonth + offset) / 12);
      // Flex-mode month filter. Undefined = "Any" (no narrowing). Applied
      // before plausibility so a spot's best month is found AMONG the
      // user's allowed months — not "best month overall, then dropped if
      // not in the set" (which would lose a spot whose peak is July when
      // the user picked January but who's still kiteable in January).
      if (allowedMonthIdxs && !allowedMonthIdxs.has(mIdx)) continue;
      // Peak-season + threshold + plausibility, all via isClimatologyKiteable
      // — the SAME gate the home explorer uses, so the explorer and this pool
      // can never surface different sets (no "shown on home, 0 on /deals"
      // dead-end). Drops off-season months (winter-peak spot in a summer
      // search), sub-threshold months, and corrupted climatology cells.
      if (
        !isClimatologyKiteable(
          spot,
          mIdx,
          minHoursPerDay,
          respectBestMonths,
        )
      ) continue;
      const hours = hoursArr[mIdx] ?? 0;
      // Strictly-better OR equal-but-closer (lower offset wins).
      if (hours > bestScore || (hours === bestScore && offset < bestOffset)) {
        bestScore = hours;
        bestIdx = mIdx;
        bestYear = yr;
        bestOffset = offset;
      }
    }
    if (bestIdx === -1) continue;

    // First Saturday of the best month — a natural travel week that also
    // matches the warm-prices cron's cached window (was day 14, which matched
    // no warmed window and made every result cluster on "14–21").
    const depart = firstSaturdayOnOrAfter(bestYear, bestIdx, today);
    const ret = new Date(depart);
    ret.setDate(ret.getDate() + tripLenDays);
    const daysAhead = Math.round(
      (depart.getTime() - today.getTime()) / (1000 * 60 * 60 * 24),
    );

    out.push({
      spot,
      monthIdx: bestIdx,
      year: bestYear,
      hoursPerDay: bestScore,
      monthName: MONTH_NAMES[bestIdx],
      departISO: ymdLocal(depart),
      returnISO: ymdLocal(ret),
      daysAhead,
    });
  }

  // Sort by peak score descending. Ties: closer month first.
  out.sort((a, b) => {
    if (b.hoursPerDay !== a.hoursPerDay) return b.hoursPerDay - a.hoursPerDay;
    return a.daysAhead - b.daysAhead;
  });
  return out;
}

/**
 * Convenience: build the months-window from a [start, end] date range.
 * Inclusive on both ends; wraps year boundaries (Dec 28 → Jan 5 → [12, 1]).
 */
export function monthsInRange(start: Date, end: Date): number[] {
  const months = new Set<number>();
  const d = new Date(start);
  while (d <= end) {
    months.add(d.getMonth() + 1);
    d.setDate(d.getDate() + 1);
    // Cap iteration at ~14 months to avoid pathological inputs (the trip
    // window UI bounds to <60 days).
    if (months.size >= 14) break;
  }
  return Array.from(months).sort((a, b) => a - b);
}

export function rankSpotsForSixMonths(
  spots: KiteSpot[],
  userLocation: UserLocation | null
): SixMonthOpportunity[] {
  const today = new Date();
  const opportunities: SixMonthOpportunity[] = [];

  for (let i = 1; i <= 6; i++) {
    const date = new Date(today.getFullYear(), today.getMonth() + i, 1);
    const month = date.getMonth() + 1;
    const year = date.getFullYear();
    const monthName = MONTH_NAMES[date.getMonth()];

    for (const spot of spots) {
      const { score: seasonScore, label: seasonLabel } = scoreSeasonalMonth(spot, month);
      if (seasonScore < 30) continue; // skip off-season spots

      const proximity = scoreProximity(spot, userLocation);
      const composite = Math.round(seasonScore * 0.75 + proximity * 0.25);

      // Estimate kiteable days from season score
      const estimatedKiteableDays =
        seasonScore >= 70
          ? Math.round(15 + ((seasonScore - 70) / 30) * 10) // 15–25 prime
          : Math.round(8 + ((seasonScore - 40) / 30) * 6);  // 8–14 shoulder

      opportunities.push({
        spot,
        month,
        monthName,
        year,
        seasonScore,
        proximityScore: proximity,
        compositeScore: composite,
        seasonLabel,
        estimatedKiteableDays,
      });
    }
  }

  return opportunities.sort((a, b) => b.compositeScore - a.compositeScore);
}

export interface BestWindow {
  day: string;        // "Saturday"
  date: string;       // "2026-03-28"
  startHour: number;
  endHour: number;
  avgWindKts: number;
  minWindKts: number;
  maxWindKts: number;
  direction: string;  // "NE"
  recommendedSize: string;
}

export function recommendKiteSize(windKts: number, sportMode: SportMode = "kite"): string {
  if (sportMode === "wing") {
    if (windKts >= 25) return "3.5m wing";
    if (windKts >= 20) return "4m wing";
    if (windKts >= 15) return "5m wing";
    if (windKts >= 10) return "6m wing";
    return "7m+ wing";
  }
  if (sportMode === "windsurf") {
    if (windKts >= 30) return "4.2m sail";
    if (windKts >= 25) return "4.7m sail";
    if (windKts >= 20) return "5.5m sail";
    if (windKts >= 15) return "6.5m sail";
    if (windKts >= 12) return "7.5m sail";
    return "8.5m+ sail";
  }
  if (windKts >= 28) return "7m";
  if (windKts >= 22) return "9m";
  if (windKts >= 18) return "10m";
  if (windKts >= 15) return "12m";
  if (windKts >= 12) return "14m";
  return "17m+";
}

export function findBestWindow(
  hourly: HourlyWind[],
  sportMode: SportMode = "kite",
  windowSize: number = 4
): BestWindow | null {
  const cfg = SPORT_CONFIG[sportMode];
  const minKts = cfg.minKts;

  // Filter to daytime hours only (8-18)
  const daytime = hourly.filter((h) => {
    const hour = hourFromTime(h.time);
    return hour >= 8 && hour <= 18;
  });

  if (daytime.length < windowSize) return null;

  let bestAvg = 0;
  let bestStart = 0;

  for (let i = 0; i <= daytime.length - windowSize; i++) {
    const window = daytime.slice(i, i + windowSize);
    // All hours must be from the same day
    const day0 = window[0].time.split("T")[0];
    const dayLast = window[window.length - 1].time.split("T")[0];
    if (day0 !== dayLast) continue;

    // All hours must be rideable
    const allRideable = window.every((h) => h.windSpeedKts >= minKts);
    if (!allRideable) continue;

    const avg = window.reduce((s, h) => s + h.windSpeedKts, 0) / windowSize;
    // Prefer wind in the sport's sweet spot
    const [optMin, optMax] = cfg.sweetSpot;
    const sweetSpotBonus = avg >= optMin && avg <= optMax ? 10 : 0;

    if (avg + sweetSpotBonus > bestAvg) {
      bestAvg = avg + sweetSpotBonus;
      bestStart = i;
    }
  }

  if (bestAvg === 0) return null;

  const window = daytime.slice(bestStart, bestStart + windowSize);
  const speeds = window.map((h) => h.windSpeedKts);
  const directions = window.map((h) => h.windDirectionDeg);
  const avgWind = speeds.reduce((a, b) => a + b, 0) / speeds.length;
  const dir = dominantDirection(directions);
  const startHour = hourFromTime(window[0].time);
  const endHour = hourFromTime(window[window.length - 1].time) + 1;

  const dateStr = window[0].time.split("T")[0];
  const date = new Date(dateStr + "T12:00:00Z");
  const dayName = date.toLocaleDateString("en-US", { weekday: "long", timeZone: "UTC" });

  return {
    day: dayName,
    date: dateStr,
    startHour,
    endHour,
    avgWindKts: Math.round(avgWind),
    minWindKts: Math.round(Math.min(...speeds)),
    maxWindKts: Math.round(Math.max(...speeds)),
    direction: degreesToCardinal(dir),
    recommendedSize: recommendKiteSize(avgWind, sportMode),
  };
}

// Maximum acceptable gust-to-sustained ratio for a "kiteable" hour. Above
// this threshold the kite surges violently in gusts and stalls in lulls —
// uncomfortable to fly and dangerous for learners. Real examples:
//   10 kt sustained + 20 kt gusts (ratio 2.0) → excluded ✓
//   20 kt sustained + 25 kt gusts (ratio 1.25) → included ✓
//   15 kt sustained + 22 kt gusts (ratio 1.47) → included ✓
// Applied in both `kiteableHoursPct` (ride-time %) and `isDayKiteable`
// (trip-day count) so the same quality gate is used consistently.
export const MAX_GUST_RATIO = 1.8;

// --- Kiteable hours % ---
// % of trip daylight hours at/over the wind threshold (gust + direction gated).
export function kiteableHoursPct(
  forecast: HourlyWind[],
  minWindKts: number = 12,
  spotId?: string,
): number {
  return summarizeRidingTime(forecast, minWindKts, spotId).rideableHoursPct;
}

// --- Wind Value Score ---
// Single metric the whole app speaks in. Collapses the old Rating / $$$ /
// Trip Score / numeric Score into one 1–5★ answer to:
//   "How good is the wind at this spot, relative to what the flight costs?"

export const WIND_VALUE_WIND_WEIGHT = 0.6;   // wind quality share of blended score
export const WIND_VALUE_PRICE_WEIGHT = 0.4;  // flight value share of blended score

export interface WindValueInput {
  avgWindKts: number;                // avg wind over the trip/forecast window
  rideableHoursPct: number;          // 0–100, % daytime hours at/over threshold
  estimatedFlightCost?: number | null; // round-trip, EUR or USD; null = unknown
  /**
   * Optional. % of days in the trip window that are "kiteable"
   * (≥3 daytime hours above the user's minWind threshold).
   * When provided, wind quality uses the unified kiteable-days curve
   * from `ratingFromKiteablePct` — same rating the deals page shows.
   */
  kiteableDaysPct?: number;
}

export interface WindValueScore {
  stars: number;                     // 1.0–5.0, one decimal
  windQualityStars: number;          // 0–5, the wind component
  flightValueStars: number | null;   // 0–5, or null when price is unknown
}

// Wind quality anchors (per spec): 10 kts = 1★, 15 kts = 3★, 22 kts = 5★.
// Linear between anchors; flat outside.
function windSpeedToStars(avgKts: number): number {
  if (avgKts <= 10) return 1;
  if (avgKts < 15) return 1 + ((avgKts - 10) / 5) * 2;   // 10→1, 15→3
  if (avgKts < 22) return 3 + ((avgKts - 15) / 7) * 2;   // 15→3, 22→5
  return 5;
}

// Flight cost → 0–5 stars. Absolute thresholds (not percentile): one Amadeus
// call per visible card, scales to thousands of spots, degrades gracefully
// when a single price is missing. Anchors follow the prior EUR affordability
// brackets — ~equivalent in USD at current FX for kite-trip budgeting.
// < 200  → 5★ (rare steal)
// 200–400 → 5★ → 4★
// 400–800 → 4★ → 2★
// 800–2500 → 2★ → 0.1★, then floor
function priceToFlightValueStars(cost: number): number {
  if (cost < 200) return 5;
  if (cost <= 400) return 5 - ((cost - 200) / 200) * 1;   // 5 → 4
  if (cost <= 800) return 4 - ((cost - 400) / 400) * 2;   // 4 → 2
  return Math.max(0.1, 2 - ((cost - 800) / 1700) * 1.9);
}

// Mirrors MIN_SAMPLES_FOR_DEAL in flight-price-history.ts. Duplicated, not
// imported: that module is server-only (Supabase client), and this runs in the
// deals-card client bundle.
const MIN_SAMPLES_FOR_VALUE = 3;

/**
 * Flight-value rating (0–5) for the $-icons on the deals cards. More filled =
 * better value. Median-relative when the route has a trusted 90-day median:
 *   price ≤ ½ median ("low")      → 5
 *   price = median ("standard")   → 3.5
 *   price = 2× median ("double")  → 1
 * Linear between the anchors, clamped 1–5. Falls back to absolute price bands
 * when there's no trusted median yet (cold routes in the history-bootstrap
 * period) so every priced card still shows a value.
 */
export function flightValueStars(
  amount: number,
  median: number | null,
  sampleCount: number,
  typicalSource: "history" | "baseline" | "estimate" | null = null,
): number {
  if (!Number.isFinite(amount) || amount <= 0) return 0;
  const trusted =
    typicalSource === "baseline" || typicalSource === "estimate"
      ? median != null && median > 0
      : median != null && median > 0 && sampleCount >= MIN_SAMPLES_FOR_VALUE;
  if (!trusted || median == null) return clamp(priceToFlightValueStars(amount), 0, 5);
  const ratio = amount / median;
  let stars: number;
  if (ratio <= 0.5) stars = 5;
  else if (ratio <= 1) stars = 5 - ((ratio - 0.5) / 0.5) * 1.5;   // 5 → 3.5
  else if (ratio <= 2) stars = 3.5 - ((ratio - 1) / 1) * 2.5;     // 3.5 → 1
  else stars = 1;
  return clamp(stars, 0, 5);
}

/**
 * Computes the Wind Value Score. When flight cost is unknown (common — prices
 * are fetched per-card, often after first paint), the score falls back to wind
 * quality alone so the UI never stalls.
 */
export function calculateWindValueScore(input: WindValueInput): WindValueScore {
  // Wind quality: blend two signals so neither alone can mislead —
  //   - kiteableDaysPct = consistency (how many days of the window kite).
  //   - avgWindKts       = strength (how windy when it does blow).
  // The mean of the two ratings keeps a windy-but-patchy fortnight off the
  // 0★ "no wind" floor (a real-wind spot with a quiet 14 days), and stops a
  // thin/weak forecast that happens to score a high pct from showing a bogus
  // 5★. Falls back to the legacy avg-speed + rideable-hours logic when the
  // caller hasn't supplied the pct.
  let windQualityStars: number;
  if (input.kiteableDaysPct != null) {
    windQualityStars =
      (ratingFromKiteablePct(input.kiteableDaysPct) +
        windSpeedToStars(input.avgWindKts)) /
      2;
  } else {
    windQualityStars = windSpeedToStars(input.avgWindKts);
    if (input.rideableHoursPct > 70) {
      windQualityStars = Math.min(5, windQualityStars + 0.5);
    }
  }
  windQualityStars = clamp(windQualityStars, 0, 5);

  // Flight value: null when price unknown (graceful fallback per UI-06 pattern)
  const hasPrice =
    input.estimatedFlightCost !== null &&
    input.estimatedFlightCost !== undefined &&
    input.estimatedFlightCost > 0;

  if (!hasPrice) {
    return {
      stars: Math.round(windQualityStars * 10) / 10,
      windQualityStars: Math.round(windQualityStars * 10) / 10,
      flightValueStars: null,
    };
  }

  const flightValueStars = clamp(
    priceToFlightValueStars(input.estimatedFlightCost as number),
    0,
    5
  );

  const blended =
    windQualityStars * WIND_VALUE_WIND_WEIGHT +
    flightValueStars * WIND_VALUE_PRICE_WEIGHT;

  return {
    stars: Math.round(clamp(blended, 0, 5) * 10) / 10,
    windQualityStars: Math.round(windQualityStars * 10) / 10,
    flightValueStars: Math.round(flightValueStars * 10) / 10,
  };
}

// ── Wind-deal value (deals page) ─────────────────────────────────────────
// "How good is the wind relative to what the flight costs?" Absolute fare
// always bites: same wind + higher $ → lower stars. Deal-vs-typical discount
// is already reflected in a lower absolute fare — a multiplicative boost was
// clamping both a $679 and a $1109 "deal" to 5★ for the same wind.
//
// Product rule (wind-dominant): Wind Value = windQuality × affordabilityFactor.
// Price scales wind quality; it never replaces it. Affordability factor ranges
// from WIND_DEAL_WIND_WEIGHT (worst fare) to 1.0 (best fare), so a weak-wind
// spot cannot outrank a strong-wind spot via a cheap ticket (e.g. ~1★ Barbados
// stays below ~4★+ Îles-de-la-Madeleine even when Madeleine is much dearer).

// Floor of the affordability factor (worst fare) and the share price can add
// back toward 1.0 (best fare). Tunable; sum must stay 1 so a steal never
// exceeds pure wind quality.
export const WIND_DEAL_WIND_WEIGHT = 0.6;
export const WIND_DEAL_AFFORD_WEIGHT = 0.4;

// Retained for callers / tests that still reference the old boost knobs.
// calculateWindDealScore no longer applies them to display or sort.
export const DEAL_GAIN = 1.0;
export const DEAL_DISCOUNT_CAP = 0.4;

export interface WindDealInput {
  ridePct: number;             // 0–100, % of trip daylight hours at/over threshold
  flightCost: number | null;   // canonical USD; null = unknown
  /** Ignored for scoring — absolute fare already encodes bargains. Kept for API compat. */
  discountPct?: number | null;
}

export interface WindDealScore {
  displayStars: number;        // 0–5, same number the list sorts on
  sortValue: number;           // identical to displayStars
  ridePct: number;             // echoed (finite) for the comparator's wind tiebreak
}

/**
 * Display-only Wind Value label (one decimal). `peers` is ignored; kept for
 * call-site compatibility. Sorting uses unrounded `displayStars`.
 */
export function formatWindDealStars(
  score: number,
  peers: readonly number[] = [],
): string {
  void peers;
  return formatWindScoreDisplay(score);
}

/**
 * Wind-dominant value score for the deals page.
 *
 * Blend (multiplicative):
 *   windQualityStars × (WIND_DEAL_WIND_WEIGHT + WIND_DEAL_AFFORD_WEIGHT × flightNorm)
 * where `flightNorm` is absolute-fare flight-value stars / 5 (0–1). Price only
 * scales wind quality down from a perfect-fare ceiling of `windQualityStars`;
 * it cannot lift a sub-2★ wind spot above a 4★+ wind spot. When `flightCost`
 * is unknown the score is wind-only (no price penalty).
 *
 * `displayStars` and `sortValue` are the same unrounded blend so Best Value
 * order is the number on the card. Equal wind + a cheaper fare is always a
 * strictly higher score (`priceToFlightValueStars` is strictly decreasing).
 * Do not 1-decimal-round here — that hid $1,302 vs $1,448 behind a shared 3.5.
 * `formatWindDealStars` is the only rounding, at render. `discountPct` is
 * accepted but ignored — a below-typical fare already lowers `flightCost`.
 *
 * Inputs are coerced to finite values up front: a NaN from an upstream parse
 * would otherwise propagate into the comparator (which subtracts windValueSort /
 * ridePct) and corrupt the sort order.
 */
export function calculateWindDealScore(input: WindDealInput): WindDealScore {
  const ridePct = Number.isFinite(input.ridePct) ? input.ridePct : 0;
  const windQualityStars = clamp(ratingFromKiteablePct(ridePct), 0, 5);

  const hasPrice =
    input.flightCost != null &&
    input.flightCost > 0 &&
    Number.isFinite(input.flightCost);

  let blended = windQualityStars;
  if (hasPrice) {
    const flightNorm =
      clamp(priceToFlightValueStars(input.flightCost as number), 0, 5) / 5;
    const affordabilityFactor =
      WIND_DEAL_WIND_WEIGHT + WIND_DEAL_AFFORD_WEIGHT * flightNorm;
    blended = windQualityStars * affordabilityFactor;
  }

  const stars = clamp(blended, 0, 5);
  return {
    displayStars: stars,
    sortValue: stars,
    ridePct,
  };
}

// ── Destination-level ranking (Phase 03.5 server-side ranker) ─────────
// Calls rankSpotsForWindow per destination then lifts the constituent-spot
// rankings to destination-level rows. The "best" constituent (highest
// windScore) drives each destination's headline wind metrics; the full
// sorted constituent list is preserved on `spots` so the UI can render the
// +N expansion or per-spot recommender.
//
// This is the server-side counterpart to the client-side aggregator in
// destinations.ts (aggregateSpotsByDestination). Both share the same
// RankedDestination shape so the API response and the client-rendered
// fallback agree on field semantics.
export function rankDestinations(
  destinations: Destination[],
  forecasts: Map<string, HourlyWind[]>,
  startDate: Date,
  endDate: Date,
  userLocation: UserLocation | null,
  minWindKts: number,
  sportMode: SportMode = "kite",
): RankedDestination[] {
  const result: RankedDestination[] = [];
  for (const destination of destinations) {
    if (destination.spots.length === 0) continue;
    const rankedSpots = rankSpotsForWindow(
      destination.spots,
      forecasts,
      startDate,
      endDate,
      userLocation,
      minWindKts,
      sportMode,
    );
    if (rankedSpots.length === 0) continue;
    // rankSpotsForWindow returns spots sorted by tripScore desc, so [0] is
    // the destination's best constituent.
    const sorted = rankedSpots;
    const best = sorted[0];
    const hasTransfer = sorted.some((r) => r.spot.transfer != null);
    result.push({
      destination,
      best,
      spots: sorted,
      hasTransfer,
      spotCount: sorted.length,
    });
  }

  return result.sort((a, b) => {
    const aScore = a.best.tripScore ?? a.best.kiteableDaysPct ?? 0;
    const bScore = b.best.tripScore ?? b.best.kiteableDaysPct ?? 0;
    if (aScore !== bScore) return bScore - aScore;
    return b.best.compositeScore - a.best.compositeScore;
  });
}

// ── Candidate selection (deal-engine Layer 1) ────────────────────────────────
// Narrow ~410 spots to the top-N worth pricing, using ONLY cached wind +
// great-circle distance. ZERO flight API calls. Distance is an INTERNAL ranking
// signal — callers must never render distanceKm / estTravelHours / rankScore as
// a price, cost, or estimate. See directives/search-deal-engine.md.

// Distance → travel-time proxy. Without a real itinerary we approximate total
// door-to-door time as great-circle ÷ cruise speed + a fixed overhead (taxi,
// check-in, security, one transfer buffer). Tunable; documented in the directive.
const CRUISE_KMH = 800;
const FIXED_TRAVEL_OVERHEAD_H = 2;
export const MAX_TRAVEL_HOURS = 12;
// Same decay radius as rankSpotsForWindow's tripScore so "value" mode here and
// the leaderboard agree on how hard distance is penalized. Tightened from
// 5000 to 3000: at 5000, LHR → Montreal (≈5500 km) decayed to 0.33, enough
// that a 95%-ridePct windy North American spot could still outrank a
// moderately windy spot 20% that far away. 3000 pushes the balance so a
// close moderate deal beats a far great one at the ridePct differences
// Hendrik actually sees.
export const DISTANCE_DECAY_KM = 3000;
// >DUFFEL_MAX_CONNECTIONS is excluded once a real itinerary is known (Layer 2/3).
// In Layer 1 numConnections is unknown, so the gate is a no-op there. Matches
// the product Duffel search ceiling (up to two connections).
export const MAX_CONNECTIONS_GATE = DUFFEL_MAX_CONNECTIONS;

export type CandidateSortMode = "value" | "wind";

export interface OriginRef {
  iata: string;
  lat: number;
  lon: number;
}

// Wind signal + connection info per spot, assembled by the caller from cached
// climatology + forecast (e.g. mapped from rankSpotsForWindow output). Kept
// minimal so the pure selection logic is unit-testable without the forecast
// machinery.
export interface CandidateSpot {
  spot: KiteSpot;
  kiteableDaysPct: number;   // 0..100, the wind signal
  rideableDays: number;      // absolute kiteable-day count; 0 → hard-gated out
  avgWindKts: number;        // wind strength, used as a tiebreak
  numConnections?: number;   // known only after a real itinerary is fetched
}

export interface Candidate {
  spot: KiteSpot;
  kiteableDaysPct: number;
  avgWindKts: number;
  // INTERNAL signals — do not surface as price/cost/estimate.
  distanceKm: number;
  estTravelHours: number;
  rankScore: number;
  numConnections: number | null;
}

export function estimateTravelHours(distanceKm: number): number {
  return distanceKm / CRUISE_KMH + FIXED_TRAVEL_OVERHEAD_H;
}

/**
 * Pure hard-gate filter. Excludes a spot — regardless of wind — when it's over
 * the travel-time gate, has zero rideable days, or (when a real itinerary is
 * known) needs more than DUFFEL_MAX_CONNECTIONS (2) connections. Deterministic; no API.
 */
export function applyHardGates(inputs: CandidateSpot[], origin: OriginRef): CandidateSpot[] {
  return inputs.filter((c) => {
    if (c.rideableDays <= 0) return false;
    const distanceKm = haversineDistance(origin.lat, origin.lon, c.spot.lat, c.spot.lon);
    if (estimateTravelHours(distanceKm) > MAX_TRAVEL_HOURS) return false;
    if (c.numConnections != null && c.numConnections > MAX_CONNECTIONS_GATE) return false;
    return true;
  });
}

/**
 * Select the top-N candidates worth pricing. "value" ranks wind × distance
 * decay (a near, decent-wind spot beats a far, great-wind one); "wind" ignores
 * distance entirely (surfaces far spots with the best wind). Stable + fully
 * deterministic (tiebreaks on wind strength then spot id). ZERO flight calls.
 */
export function selectCandidates(
  inputs: CandidateSpot[],
  origin: OriginRef,
  opts: { sortMode?: CandidateSortMode; n?: number } = {},
): Candidate[] {
  const sortMode = opts.sortMode ?? "value";
  const n = opts.n ?? 25;

  const gated = applyHardGates(inputs, origin);

  const scored: Candidate[] = gated.map((c) => {
    const distanceKm = haversineDistance(origin.lat, origin.lon, c.spot.lat, c.spot.lon);
    const distanceMult = Math.exp(-distanceKm / DISTANCE_DECAY_KM);
    const windScore = c.kiteableDaysPct;
    const rankScore = sortMode === "wind" ? windScore : windScore * distanceMult;
    return {
      spot: c.spot,
      kiteableDaysPct: c.kiteableDaysPct,
      avgWindKts: c.avgWindKts,
      distanceKm,
      estTravelHours: estimateTravelHours(distanceKm),
      rankScore,
      numConnections: c.numConnections ?? null,
    };
  });

  scored.sort((a, b) => {
    if (b.rankScore !== a.rankScore) return b.rankScore - a.rankScore;
    if (b.avgWindKts !== a.avgWindKts) return b.avgWindKts - a.avgWindKts;
    return a.spot.id < b.spot.id ? -1 : a.spot.id > b.spot.id ? 1 : 0;
  });

  return scored.slice(0, n);
}
