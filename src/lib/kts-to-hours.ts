/**
 * Mean daytime knots → avg hours/day with wind ≥ 15 kt (10 h kiting window).
 * Used by scripts/fix_legacy_knots_climatology.mjs (run via tsx) and its
 * tests; mirrored in scripts/build_spots_data.py (KTS_TO_HOURS_CURVE).
 * Lives in src/ (not scripts/) because .vercelignore drops scripts/ and the
 * deployed build type-checks the tests that import it. No imports on purpose
 * so the script can load it without the @/ path aliases.
 */
const WINDOW_HOURS = 10;

function daylightHoursAt(latDeg: number, monthIdx: number): number {
  const dayOfYear = monthIdx * 30.5 + 15;
  const decl = ((23.44 * Math.PI) / 180) * Math.sin((2 * Math.PI * (dayOfYear - 80)) / 365);
  const cosH = -Math.tan((latDeg * Math.PI) / 180) * Math.tan(decl);
  if (cosH >= 1) return 0;
  if (cosH <= -1) return 24;
  return (2 * Math.acos(cosH) * 12) / Math.PI;
}

// Empirical knots → hours/day ≥ 15 kt curve: median measured hours per 1-kt
// bin over the spots that carry 10-yr ERA5 hours AND mean knots (1,400+
// spot-months). Above 14 kt samples are thin (n ≤ 15), so those points sit
// at or below the bin median. Replaced a Rayleigh model that under-counted
// strong trade winds by ~2 h/day at 15–18 kt, which pushed every estimated
// tropical spot below measured (European) ones.
export const KTS_TO_HOURS_CURVE: ReadonlyArray<readonly [number, number]> = [
  [5, 0], [6, 0.12], [7, 0.33], [8, 0.56], [9, 0.97], [10, 1.51], [11, 2.15],
  [12, 2.84], [13, 3.75], [14, 4.9], [15, 5.9], [16, 6.6], [17, 7.2],
  [18, 7.6], [20, 8.2], [25, 8.8],
];

function curveHours(meanKts: number): number {
  const c = KTS_TO_HOURS_CURVE;
  if (meanKts <= c[0][0]) return 0;
  if (meanKts >= c[c.length - 1][0]) return c[c.length - 1][1];
  for (let i = 1; i < c.length; i++) {
    const [x1, y1] = c[i];
    if (meanKts <= x1) {
      const [x0, y0] = c[i - 1];
      return y0 + ((meanKts - x0) / (x1 - x0)) * (y1 - y0);
    }
  }
  return 0;
}

export function estimateKiteableHours(meanKts: number, latDeg: number, monthIdx: number): number {
  if (!Number.isFinite(meanKts) || meanKts <= 0) return 0;
  const cap = 0.9 * Math.min(daylightHoursAt(latDeg, monthIdx), WINDOW_HOURS);
  return Math.round(Math.min(curveHours(meanKts), cap) * 100) / 100;
}

