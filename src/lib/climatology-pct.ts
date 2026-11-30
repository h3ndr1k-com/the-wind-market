/**
 * Climatology rideable % — shared by deals “Typical”, Wind by Month, and
 * other historical surfaces so they cannot drift on denominator.
 *
 * Must match scripts/refresh_climatology_from_ts.py (local hours 9–18 →
 * 10 hourly buckets per day). Live forecast riding time still uses
 * RIDING_DAY_HOURS (8) in scoring.ts — that is a different metric.
 */

export const KITING_DAY_HOURS = 10;

/** Hours/day with rideable wind → % of a 10h kiting day (0–100). */
export function climatologyRideablePct(hoursPerDay: number): number {
  if (!Number.isFinite(hoursPerDay) || hoursPerDay <= 0) return 0;
  return Math.min(100, Math.round((hoursPerDay / KITING_DAY_HOURS) * 100));
}

/**
 * Average hours/day ≥ 12 kt → estimated % of days in the month that are
 * "kiteable" (≥ MIN_KITEABLE_HOURS = 3 h ≥ threshold), i.e. the quantity
 * `calculateWindValueScore({ kiteableDaysPct })` is calibrated for on the live
 * forecast path. Feeding the 10 h window share (climatologyRideablePct) there
 * instead under-rates every real spot: the best trade-wind months only reach
 * ~5–8 h/day, which is 50–80% of the window but ~85–100% of days kiteable.
 *
 * Anchors come from a simple wind model, not daily observations (no hourly
 * archive in-repo): daily mean wind scattered around the monthly mean with a
 * CV of 0.25–0.35, Rayleigh-distributed hours within each day over the 9–18
 * local window, a day counting as kiteable when ≥ 3 h clear the threshold (fitted at 15 kt;
 * the hours→days relation barely depends on the threshold, so it is reused
 * unchanged for 12 kt hours since 2026-11). Values are
 * the midpoint of the two CV runs, rounded. Monotone piecewise-linear.
 */
const KITEABLE_DAYS_PCT_ANCHORS: ReadonlyArray<readonly [number, number]> = [
  [0, 0],
  [1, 5],
  [1.5, 12],
  [2, 25],
  [2.5, 37],
  [3, 50],
  [3.5, 60],
  [4, 70],
  [4.5, 78],
  [5, 85],
  [6, 93],
  [7, 100],
];

/** Linear interpolation over sorted [x, y] anchors, flat beyond the ends. */
export function interpolateAnchors(
  x: number,
  anchors: ReadonlyArray<readonly [number, number]>,
): number {
  const first = anchors[0];
  const last = anchors[anchors.length - 1];
  if (x <= first[0]) return first[1];
  if (x >= last[0]) return last[1];
  for (let i = 1; i < anchors.length; i++) {
    const [x1, y1] = anchors[i];
    if (x <= x1) {
      const [x0, y0] = anchors[i - 1];
      return y0 + ((y1 - y0) * (x - x0)) / (x1 - x0);
    }
  }
  return last[1];
}

/** Hours/day with ≥ 12 kt → estimated % of kiteable days (0–100, rounded). */
export function climatologyKiteableDaysPct(hoursPerDay: number): number {
  if (!Number.isFinite(hoursPerDay) || hoursPerDay <= 0) return 0;
  return Math.round(interpolateAnchors(hoursPerDay, KITEABLE_DAYS_PCT_ANCHORS));
}
