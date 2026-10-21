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
