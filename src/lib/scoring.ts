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
import { haversineDistance, clamp } from "./utils";

function scoreWindSpeed(avgKts: number): number {
  if (avgKts < 8) return 0;
  if (avgKts < 12) return 10 + ((avgKts - 8) / 4) * 30;
  if (avgKts < 15) return 40 + ((avgKts - 12) / 3) * 30;
  if (avgKts <= 25) return 80 + ((Math.min(avgKts, 22) - 15) / 7) * 20;
  if (avgKts <= 30) return 100 - ((avgKts - 25) / 5) * 40;
  return Math.max(20, 60 - ((avgKts - 30) / 10) * 40);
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

export function scoreWind(hourly: HourlyWind[]): {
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

  const speedScore = scoreWindSpeed(avgSpeed);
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

export function groupForecastByDay(hourly: HourlyWind[]): DayForecast[] {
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
      const wind = scoreWind(source);
      const kiteableHours = daytime.filter((h) => h.windSpeedKts >= 12).length;
      return { date, daytime, all, kiteableHours, ...wind };
    });
}

export function rankSpots(
  spots: KiteSpot[],
  forecasts: Map<string, HourlyWind[]>,
  targetDate: Date | null,
  userLocation: UserLocation | null
): RankedSpot[] {
  const ranked = spots.map((spot) => {
    const allHourly = forecasts.get(spot.id) || [];
    const filtered = filterDaytimeHours(allHourly, targetDate);
    const wind = scoreWind(filtered);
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
  userLocation: UserLocation | null
): RankedLocation[] {
  const ranked = locations.map((location) => {
    const spots = spotsByLocation.get(location.slug) || [];
    const rankedSpots = rankSpots(spots, forecasts, targetDate, userLocation);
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
