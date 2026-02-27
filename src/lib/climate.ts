import { KiteSpot, HourlyWind, DateRange } from "@/types";

/**
 * Climate-based wind estimates for dates beyond the 16-day forecast window.
 *
 * Uses the spot's bestMonths metadata to estimate wind quality:
 * - Best months: avg 16 kts (sweet spot for kiting)
 * - Shoulder months (±1 from best): avg 12 kts (rideable)
 * - Off-season months: avg 7 kts (mostly too light)
 *
 * These are rough estimates. The UI should clearly label them as "climate averages"
 * vs real forecast data.
 */

interface ClimateEstimate {
  avgWindSpeedKts: number;
  gustSpeedKts: number;
  consistencyScore: number; // 0-100, how reliable the wind is in this month
  isInSeason: boolean;
}

function getShoulderMonths(bestMonths: number[]): number[] {
  const shoulder = new Set<number>();
  for (const m of bestMonths) {
    const prev = m === 1 ? 12 : m - 1;
    const next = m === 12 ? 1 : m + 1;
    if (!bestMonths.includes(prev)) shoulder.add(prev);
    if (!bestMonths.includes(next)) shoulder.add(next);
  }
  return Array.from(shoulder);
}

export function getClimateEstimate(spot: KiteSpot, month: number): ClimateEstimate {
  const isBest = spot.bestMonths.includes(month);
  const shoulderMonths = getShoulderMonths(spot.bestMonths);
  const isShoulder = shoulderMonths.includes(month);

  if (isBest) {
    return {
      avgWindSpeedKts: 16 + Math.random() * 4 - 2, // 14-18 range
      gustSpeedKts: 22 + Math.random() * 4 - 2,
      consistencyScore: 80,
      isInSeason: true,
    };
  }
  if (isShoulder) {
    return {
      avgWindSpeedKts: 11 + Math.random() * 3 - 1.5, // 9.5-12.5 range
      gustSpeedKts: 16 + Math.random() * 4 - 2,
      consistencyScore: 50,
      isInSeason: false,
    };
  }
  // Off-season
  return {
    avgWindSpeedKts: 6 + Math.random() * 3 - 1.5, // 4.5-7.5 range
    gustSpeedKts: 10 + Math.random() * 4 - 2,
    consistencyScore: 20,
    isInSeason: false,
  };
}

/**
 * Generate synthetic hourly wind data for a date range using climate averages.
 * Used for dates beyond the 16-day forecast horizon.
 *
 * Returns a single daytime-hours entry per day (simplified — no hourly granularity
 * for climate data since it's already an estimate).
 */
export function generateClimateHourly(
  spot: KiteSpot,
  startDate: Date,
  endDate: Date
): HourlyWind[] {
  const hourly: HourlyWind[] = [];
  const current = new Date(startDate);

  while (current <= endDate) {
    const month = current.getMonth() + 1; // 1-indexed
    const estimate = getClimateEstimate(spot, month);

    // Generate 8am-6pm synthetic hours for this day
    for (let hour = 8; hour <= 18; hour++) {
      const d = new Date(current);
      d.setUTCHours(hour, 0, 0, 0);

      // Add some hourly variation (thermal pattern: builds midday, drops evening)
      const thermalFactor = hour <= 14
        ? 0.8 + (hour - 8) * 0.033 // ramp up 0.8→1.0
        : 1.0 - (hour - 14) * 0.05; // ramp down 1.0→0.8

      hourly.push({
        time: d.toISOString().replace(".000Z", ""),
        windSpeedKts: Math.round(estimate.avgWindSpeedKts * thermalFactor * 10) / 10,
        windDirectionDeg: Math.round(Math.random() * 360),
        gustSpeedKts: Math.round(estimate.gustSpeedKts * thermalFactor * 10) / 10,
      });
    }

    current.setDate(current.getDate() + 1);
  }

  return hourly;
}

/**
 * Compute a climate-based wind score for a date range.
 * This is a simplified scoring that avoids the full hourly analysis.
 */
export function getClimateWindScore(spot: KiteSpot, dateRange: DateRange): number {
  const { from, to } = dateRange;
  let totalScore = 0;
  let dayCount = 0;

  const current = new Date(from);
  while (current <= to) {
    const month = current.getMonth() + 1;
    const estimate = getClimateEstimate(spot, month);

    // Score based on average wind speed (same curve as live scoring)
    const avgKts = estimate.avgWindSpeedKts;
    let dayScore: number;
    if (avgKts < 8) dayScore = 0;
    else if (avgKts < 12) dayScore = 10 + ((avgKts - 8) / 4) * 30;
    else if (avgKts < 15) dayScore = 40 + ((avgKts - 12) / 3) * 30;
    else if (avgKts <= 25) dayScore = 80 + ((Math.min(avgKts, 22) - 15) / 7) * 20;
    else dayScore = 60;

    // Adjust by consistency (best months are more reliable)
    dayScore = dayScore * (estimate.consistencyScore / 100);

    totalScore += dayScore;
    dayCount++;
    current.setDate(current.getDate() + 1);
  }

  return dayCount > 0 ? Math.round(totalScore / dayCount) : 0;
}

/**
 * Determine how many days of a date range fall within the 16-day forecast window.
 */
export function getForecastCoverage(dateRange: DateRange): {
  forecastDays: number;
  climateDays: number;
  totalDays: number;
} {
  const now = new Date();
  const forecastEnd = new Date(now);
  forecastEnd.setDate(forecastEnd.getDate() + 15);

  const totalDays = Math.ceil((dateRange.to.getTime() - dateRange.from.getTime()) / (1000 * 60 * 60 * 24)) + 1;

  let forecastDays = 0;
  const current = new Date(dateRange.from);
  while (current <= dateRange.to) {
    if (current <= forecastEnd) forecastDays++;
    current.setDate(current.getDate() + 1);
  }

  return {
    forecastDays: Math.min(forecastDays, totalDays),
    climateDays: Math.max(0, totalDays - forecastDays),
    totalDays,
  };
}
