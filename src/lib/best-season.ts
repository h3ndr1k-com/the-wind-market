import type { KiteSpot } from "@/types";

const MONTH_NAMES_SHORT = [
  "Jan", "Feb", "Mar", "Apr", "May", "Jun",
  "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
];

function deriveBestMonthsFromClimatology(hoursByMonth: number[]): number[] {
  const peak = Math.max(...hoursByMonth);
  if (peak <= 0) return [];
  const threshold = Math.max(4, peak * 0.75);
  const months: number[] = [];
  for (let i = 0; i < hoursByMonth.length; i++) {
    if (hoursByMonth[i] >= threshold) months.push(i + 1);
  }
  return months;
}

/** Render 1-indexed months as compact ranges, e.g. "Jan–Jul, Oct–Dec". */
export function formatBestMonths(months: number[]): string {
  if (months.length === 0) return "";
  if (months.length === 12) return "Year-round";
  const sorted = [...months].sort((a, b) => a - b);
  const ranges: [number, number][] = [];
  let start = sorted[0];
  let prev = sorted[0];
  for (let i = 1; i < sorted.length; i++) {
    if (sorted[i] === prev + 1) {
      prev = sorted[i];
    } else {
      ranges.push([start, prev]);
      start = sorted[i];
      prev = sorted[i];
    }
  }
  ranges.push([start, prev]);
  const short = (m: number) => MONTH_NAMES_SHORT[m - 1];
  return ranges
    .map(([a, b]) => (a === b ? short(a) : `${short(a)}–${short(b)}`))
    .join(", ");
}

/** Best season label from climatology when present, else curated bestMonths. */
export function getBestSeasonLabel(
  spot: Pick<KiteSpot, "bestMonths" | "kiteableHoursByMonth">,
): string {
  const sourceMonths =
    spot.kiteableHoursByMonth && spot.kiteableHoursByMonth.length === 12
      ? deriveBestMonthsFromClimatology(spot.kiteableHoursByMonth)
      : [...spot.bestMonths];
  return formatBestMonths(sourceMonths);
}
