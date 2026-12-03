import { HourlyWind } from "@/types";
import { hourFromTime } from "@/lib/utils";

// 3-hour slots the forecast table renders (00, 03, …, 21). Shared so the wind
// rose, the table and the beyond-forecast estimate all describe the same
// series instead of the rose silently reading a different set of hours.
export const FORECAST_INTERVALS = [0, 3, 6, 9, 12, 15, 18, 21] as const;

const INTERVAL_HOURS = new Set<number>(FORECAST_INTERVALS);

/** Keep only the hours the forecast table shows. */
export function toForecastIntervals(hourly: HourlyWind[]): HourlyWind[] {
  return hourly.filter((h) => INTERVAL_HOURS.has(hourFromTime(h.time)));
}

/**
 * Format a "YYYY-MM-DD" forecast day for the rose slider.
 * Parses at LOCAL noon: bare "YYYY-MM-DD" is UTC midnight, which lands on the
 * previous weekday in the Americas — the bug where the rose slider named the
 * day before the column the user just read.
 */
export function roseDayLabel(ymd: string, locale?: string): string {
  return new Date(`${ymd}T12:00:00`).toLocaleDateString(locale, {
    weekday: "long",
    month: "short",
    day: "numeric",
  });
}
