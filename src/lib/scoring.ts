import { KiteSpot, HourlyWind, RankedSpot, UserLocation, DateRange } from "@/types";
import { haversineDistance, clamp } from "./utils";
import { getClimateWindScore, generateClimateHourly, getForecastCoverage } from "./climate";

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

/**
 * Filter hourly data to daytime hours (8am-6pm) within a date range.
 */
function filterDateRangeHours(hourly: HourlyWind[], dateRange: DateRange): HourlyWind[] {
  const fromStr = dateRange.from.toISOString().split("T")[0];
  const toStr = dateRange.to.toISOString().split("T")[0];

  return hourly.filter((h) => {
    const dateStr = h.time.split("T")[0];
    const hour = parseInt(h.time.split("T")[1].split(":")[0], 10);
    return dateStr >= fromStr && dateStr <= toStr && hour >= 8 && hour <= 18;
  });
}

/**
 * Original single-date ranking (kept for hero banner "right now" mode)
 */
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
      dataSource: "forecast" as const,
    };
  });

  return ranked.sort((a, b) => b.compositeScore - a.compositeScore);
}

/**
 * Date range ranking — blends live forecast data with climate estimates
 * for dates beyond the 16-day forecast horizon.
 */
export function rankSpotsForDateRange(
  spots: KiteSpot[],
  forecasts: Map<string, HourlyWind[]>,
  dateRange: DateRange,
  userLocation: UserLocation | null
): RankedSpot[] {
  const coverage = getForecastCoverage(dateRange);
  const forecastEnd = new Date();
  forecastEnd.setDate(forecastEnd.getDate() + 15);

  const ranked = spots.map((spot) => {
    const allHourly = forecasts.get(spot.id) || [];

    // Get forecast data for dates within the 16-day window
    const forecastRange: DateRange = {
      from: dateRange.from,
      to: new Date(Math.min(dateRange.to.getTime(), forecastEnd.getTime())),
    };
    const forecastHourly = filterDateRangeHours(allHourly, forecastRange);
    const forecastWind = scoreWind(forecastHourly);

    // Get climate estimate for dates beyond the forecast window
    let climateScore = 0;
    let climateHourly: HourlyWind[] = [];
    let dataSource: "forecast" | "climate" | "mixed" = "forecast";

    if (coverage.climateDays > 0) {
      const climateStart = new Date(forecastEnd);
      climateStart.setDate(climateStart.getDate() + 1);
      const climateEnd = dateRange.to;

      if (climateStart <= climateEnd) {
        climateScore = getClimateWindScore(spot, { from: climateStart, to: climateEnd });
        climateHourly = generateClimateHourly(spot, climateStart, climateEnd);
      }

      dataSource = coverage.forecastDays > 0 ? "mixed" : "climate";
    }

    // Blend forecast and climate scores weighted by day count
    const forecastWeight = coverage.forecastDays / coverage.totalDays;
    const climateWeight = coverage.climateDays / coverage.totalDays;
    const blendedWindScore = Math.round(
      forecastWind.score * forecastWeight + climateScore * climateWeight
    );

    // Combine hourly data for display
    const combinedHourly = [...forecastHourly, ...climateHourly];
    const combinedWind = scoreWind(combinedHourly);

    const proximity = scoreProximity(spot, userLocation);
    const composite = Math.round(blendedWindScore * 0.75 + proximity * 0.25);

    return {
      spot,
      windScore: blendedWindScore,
      proximityScore: proximity,
      compositeScore: composite,
      avgWindSpeedKts: combinedWind.avgSpeedKts,
      peakWindSpeedKts: combinedWind.peakSpeedKts,
      dominantDirection: combinedWind.dominantDirection,
      forecast: combinedHourly,
      dataSource,
    };
  });

  return ranked.sort((a, b) => b.compositeScore - a.compositeScore);
}
