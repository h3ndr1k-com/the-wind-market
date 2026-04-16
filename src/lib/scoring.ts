import { KiteSpot, KiteLocation, HourlyWind, RankedSpot, RankedLocation, UserLocation, SeasonLabel, SixMonthOpportunity } from "@/types";

export interface DayForecast {
  date: string; // "YYYY-MM-DD"
  daytime: HourlyWind[]; // hours 8–18
  all: HourlyWind[];
  score: number;
  avgSpeedKts: number;
  peakSpeedKts: number;
  dominantDirection: number;
  kiteableHours: number;
}
import { haversineDistance, clamp, degreesToCardinal } from "./utils";

function scoreWindSpeed(avgKts: number, sportMode: "kite" | "wing" = "kite"): number {
  // Wing foiling has a lower usable range but NOT a flat +5 bonus.
  // Wings can ride lighter wind (~12kts) but sweet spot is still 15-25kts.
  const effectiveKts = sportMode === "wing" ? avgKts + 2 : avgKts;
  if (effectiveKts < 8) return 0;
  if (effectiveKts < 12) return 10 + ((effectiveKts - 8) / 4) * 30;
  if (effectiveKts < 15) return 40 + ((effectiveKts - 12) / 3) * 30;
  if (effectiveKts <= 25) return 80 + ((Math.min(effectiveKts, 22) - 15) / 7) * 20;
  if (effectiveKts <= 30) return 100 - ((effectiveKts - 25) / 5) * 40;
  return Math.max(20, 60 - ((effectiveKts - 30) / 10) * 40);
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

export function scoreWind(hourly: HourlyWind[], sportMode: "kite" | "wing" = "kite"): {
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
      return hourly.filter((h) => {
        const hour = parseInt(h.time.split("T")[1].split(":")[0], 10);
        return hour >= 8 && hour <= 18;
      });
    }

    const dateStr = targetDate.toISOString().split("T")[0];
    return hourly.filter((h) => {
      const hour = parseInt(h.time.split("T")[1].split(":")[0], 10);
      return h.time.startsWith(dateStr) && hour >= 8 && hour <= 18;
    });
  }
  // "Right now" mode: next 48 hours, daytime only
  const now = new Date();
  const in48h = new Date(now.getTime() + 48 * 60 * 60 * 1000);
  return hourly.filter((h) => {
    const t = new Date(h.time);
    const hour = t.getUTCHours();
    return t >= now && t <= in48h && hour >= 8 && hour <= 18;
  });
}

export function groupForecastByDay(hourly: HourlyWind[], sportMode: "kite" | "wing" = "kite"): DayForecast[] {
  const dayMap = new Map<string, HourlyWind[]>();

  for (const h of hourly) {
    const date = h.time.split("T")[0];
    if (!dayMap.has(date)) dayMap.set(date, []);
    dayMap.get(date)!.push(h);
  }

  return Array.from(dayMap.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([date, all]) => {
      const daytime = all.filter((h) => {
        const hour = parseInt(h.time.split("T")[1].split(":")[0], 10);
        return hour >= 8 && hour <= 18;
      });
      const source = daytime.length > 0 ? daytime : all;
      const wind = scoreWind(source, sportMode);
      const minKts = sportMode === "wing" ? 12 : 15;
      const kiteableHours = daytime.filter((h) => h.windSpeedKts >= minKts).length;
      return { date, daytime, all, kiteableHours, ...wind };
    });
}

export function rankSpots(
  spots: KiteSpot[],
  forecasts: Map<string, HourlyWind[]>,
  targetDate: Date | null,
  userLocation: UserLocation | null,
  sportMode: "kite" | "wing" = "kite"
): RankedSpot[] {
  const ranked = spots.map((spot) => {
    const allHourly = forecasts.get(spot.id) || [];
    const filtered = filterDaytimeHours(allHourly, targetDate);
    const wind = scoreWind(filtered, sportMode);
    const proximity = scoreProximity(spot, userLocation);
    const composite = Math.round(wind.score * 0.75 + proximity * 0.25);

    return {
      spot,
      windScore: wind.score,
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
  sportMode: "kite" | "wing" = "kite"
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

export function recommendKiteSize(windKts: number, sportMode: "kite" | "wing" = "kite"): string {
  if (sportMode === "wing") {
    if (windKts >= 25) return "3.5m wing";
    if (windKts >= 20) return "4m wing";
    if (windKts >= 15) return "5m wing";
    if (windKts >= 10) return "6m wing";
    return "7m+ wing";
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
  sportMode: "kite" | "wing" = "kite",
  windowSize: number = 4
): BestWindow | null {
  const minKts = sportMode === "wing" ? 12 : 15;

  // Filter to daytime hours only (8-18)
  const daytime = hourly.filter((h) => {
    const hour = parseInt(h.time.split("T")[1].split(":")[0], 10);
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
    // Prefer wind in the "sweet spot" (18-25 for kite, 12-20 for wing)
    const optMin = sportMode === "wing" ? 12 : 18;
    const optMax = sportMode === "wing" ? 20 : 25;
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
  const startHour = parseInt(window[0].time.split("T")[1].split(":")[0], 10);
  const endHour = parseInt(window[window.length - 1].time.split("T")[1].split(":")[0], 10) + 1;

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

// --- Kiteable hours % ---
// Returns the percentage of daytime forecast hours (8-18) where wind speed
// meets or exceeds the threshold. Used by the /deals "min kite time %" filter.
// If the user sets minWindKts=20, this is "what % of daytime hours had >= 20 kts".
export function kiteableHoursPct(
  forecast: HourlyWind[],
  minWindKts: number = 12
): number {
  if (forecast.length === 0) return 0;
  const daytime = forecast.filter((h) => {
    const hour = parseInt(h.time.split("T")[1].split(":")[0], 10);
    return hour >= 8 && hour <= 18;
  });
  if (daytime.length === 0) return 0;
  const rideable = daytime.filter((h) => h.windSpeedKts >= minWindKts).length;
  return Math.round((rideable / daytime.length) * 100);
}

// --- Combined Wind × Price Score (Phase 2.3) ---

// Price affordability brackets: converts raw EUR price to [0, 100].
// Cheaper flights → higher affordability score.
const PRICE_BRACKETS: [number, number, number, number][] = [
  //  [maxPrice, affordStart, affordEnd]  (linear interpolation within bracket)
  //  priceEur < 200   → 100
  //  priceEur 200–400 → 100 → 75
  //  priceEur 400–800 → 75 → 40
  //  priceEur > 800   → 20
];

function priceToAffordability(priceEur: number): number {
  if (priceEur < 200) return 100;
  if (priceEur <= 400) return 100 - ((priceEur - 200) / 200) * 25; // 100 → 75
  if (priceEur <= 800) return 75 - ((priceEur - 400) / 400) * 35;  // 75 → 40
  return 20;
}

/**
 * Combines a wind score [0–100] with an affordability score derived from
 * a round-trip flight price. Returns a value in [0, 100].
 *
 * When priceEur is null (FAIL-03: price unknown), returns windScore unchanged.
 * windWeight defaults to 0.6 (60% wind, 40% price) per RANK-01.
 */
export function combinedScore(
  windScore: number,
  priceEur: number | null,
  windWeight: number = 0.6
): number {
  // FAIL-03: no price data → return wind score only
  if (priceEur === null || priceEur === undefined) {
    return Math.round(clamp(windScore, 0, 100));
  }

  const affordability = priceToAffordability(priceEur);

  // Normalize both to [0, 1] before combining (RANK-05)
  const windNorm = clamp(windScore, 0, 100) / 100;
  const priceNorm = clamp(affordability, 0, 100) / 100;

  const combined = (windNorm * windWeight + priceNorm * (1 - windWeight)) * 100;
  return Math.round(clamp(combined, 0, 100));
}
