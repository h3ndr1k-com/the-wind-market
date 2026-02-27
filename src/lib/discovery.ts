import { KiteSpot, TripWindow, TripDuration } from "@/types";
import { getClimateEstimate } from "./climate";

/**
 * Scan all spots across all possible trip windows within a horizon.
 * Returns the best trip opportunities ranked by wind quality.
 *
 * Evaluates weekly start dates (every 7 days) for each spot,
 * computing a wind score for each window based on climate averages.
 */
export function discoverBestWindows(
  spots: KiteSpot[],
  horizonMonths: number,
  tripDuration: TripDuration,
  region?: string,
  regionCountries?: string[]
): TripWindow[] {
  const now = new Date();
  const horizonEnd = new Date(now);
  horizonEnd.setMonth(horizonEnd.getMonth() + horizonMonths);

  // Filter spots by region if specified
  let filteredSpots = spots;
  if (region && regionCountries) {
    filteredSpots = spots.filter((s) => regionCountries.includes(s.country));
  }

  const allWindows: TripWindow[] = [];

  for (const spot of filteredSpots) {
    // Generate start dates every 7 days within the horizon
    const startDate = new Date(now);
    startDate.setDate(startDate.getDate() + 1); // start from tomorrow

    while (startDate < horizonEnd) {
      const endDate = new Date(startDate);
      endDate.setDate(endDate.getDate() + tripDuration - 1);

      // Don't go past the horizon
      if (endDate > horizonEnd) break;

      const window = scoreWindow(spot, startDate, endDate);
      allWindows.push(window);

      // Move to next week
      startDate.setDate(startDate.getDate() + 7);
    }
  }

  // Sort by wind score descending
  allWindows.sort((a, b) => b.windScore - a.windScore);

  // Deduplicate: keep only the best window per spot (unless they're >30 days apart)
  const deduped: TripWindow[] = [];
  for (const w of allWindows) {
    const existingForSpot = deduped.filter((d) => d.spot.id === w.spot.id);
    const tooClose = existingForSpot.some((d) => {
      const diff = Math.abs(d.startDate.getTime() - w.startDate.getTime());
      return diff < 30 * 24 * 60 * 60 * 1000; // within 30 days
    });
    if (!tooClose) {
      deduped.push(w);
    }
  }

  return deduped;
}

/**
 * Score a specific trip window for a spot using climate data.
 */
function scoreWindow(spot: KiteSpot, startDate: Date, endDate: Date): TripWindow {
  let totalScore = 0;
  let totalSpeed = 0;
  let dayCount = 0;
  let seasonDays = 0;

  const current = new Date(startDate);
  while (current <= endDate) {
    const month = current.getMonth() + 1;
    const estimate = getClimateEstimate(spot, month);

    // Score this day's wind
    const avgKts = estimate.avgWindSpeedKts;
    let dayScore: number;
    if (avgKts < 8) dayScore = 0;
    else if (avgKts < 12) dayScore = 10 + ((avgKts - 8) / 4) * 30;
    else if (avgKts < 15) dayScore = 40 + ((avgKts - 12) / 3) * 30;
    else if (avgKts <= 25) dayScore = 80 + ((Math.min(avgKts, 22) - 15) / 7) * 20;
    else dayScore = 60;

    dayScore = dayScore * (estimate.consistencyScore / 100);
    totalScore += dayScore;
    totalSpeed += avgKts;
    if (estimate.isInSeason) seasonDays++;
    dayCount++;

    current.setDate(current.getDate() + 1);
  }

  const windScore = dayCount > 0 ? Math.round(totalScore / dayCount) : 0;
  const avgSpeed = dayCount > 0 ? Math.round((totalSpeed / dayCount) * 10) / 10 : 0;

  return {
    spot,
    startDate: new Date(startDate),
    endDate: new Date(endDate),
    windScore,
    avgWindSpeedKts: avgSpeed,
    isInSeason: seasonDays >= dayCount * 0.5, // >50% of days in season
    seasonOverlapDays: seasonDays,
  };
}
