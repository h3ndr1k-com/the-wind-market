/**
 * Mean daytime knots → avg hours/day with wind ≥ 12 kt (10 h kiting window),
 * via an empirical ≥ 15 kt curve and a Weibull 15 → 12 kt conversion.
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

/** Estimated hours/day ≥ 15 kt from mean knots (the fitted curve above). */
export function estimateKiteableHours15(meanKts: number, latDeg: number, monthIdx: number): number {
  if (!Number.isFinite(meanKts) || meanKts <= 0) return 0;
  const cap = 0.9 * Math.min(daylightHoursAt(latDeg, monthIdx), WINDOW_HOURS);
  return Math.round(Math.min(curveHours(meanKts), cap) * 100) / 100;
}

/**
 * Estimated hours/day ≥ 12 kt (the riding threshold kiteableHoursByMonth now
 * counts): the ≥ 15 kt curve converted with hours15To12 at the same mean.
 */
export function estimateKiteableHours(meanKts: number, latDeg: number, monthIdx: number): number {
  if (!Number.isFinite(meanKts) || meanKts <= 0) return 0;
  return hours15To12(estimateKiteableHours15(meanKts, latDeg, monthIdx), meanKts, latDeg, monthIdx);
}


// ---------------------------------------------------------------------------
// ≥ 15 kt → ≥ 12 kt conversion (interim, 2026-11)
//
// Historical wind used to count hours ≥ 15 kt; the product standard (and the
// live forecast) counts riding hours at 12 kt. Until the climatology refresh
// re-measures every spot at 12 kt, existing ≥ 15 kt hours are converted with
// a Weibull wind model: per spot-month, the shape k and scale c are fitted so
// the distribution has the month's mean knots AND its measured share of hours
// ≥ 15 kt; the share ≥ 12 kt is then read off the same distribution. Without
// mean knots (or with 0 h ≥ 15 kt, which pins nothing) k falls back to
// FALLBACK_WEIBULL_K. A model, not a measurement — rows converted this way are
// flagged climatologyEstimated.
// ---------------------------------------------------------------------------

export const RIDE_THRESHOLD_KTS = 12;
const OLD_THRESHOLD_KTS = 15;
/** Median k fitted over the measured spot-months (scripts/convert_climatology_to_12kt.mjs). */
export const FALLBACK_WEIBULL_K = 2.0; // fitted: n=1066, IQR 1.73–2.35
// Fitted k is clamped to roughly the 5th–95th percentile of the measured fits.
// Outside that band the two-point fit is noise (e.g. mean ≈ 15 kt with 60% of
// hours ≥ 15 kt forces k > 6, i.e. almost every hour ≥ 12 kt).
const K_MIN = 1.3;
const K_MAX = 3.5;

function gamma(z: number): number {
  // Lanczos approximation (g = 7), accurate to ~1e-12 for z > 0.5.
  const p = [
    0.99999999999980993, 676.5203681218851, -1259.1392167224028, 771.32342877765313,
    -176.61502916214059, 12.507343278686905, -0.13857109526572012, 9.9843695780195716e-6,
    1.5056327351493116e-7,
  ];
  if (z < 0.5) return Math.PI / (Math.sin(Math.PI * z) * gamma(1 - z));
  z -= 1;
  let x = p[0];
  for (let i = 1; i < 9; i++) x += p[i] / (z + i);
  const t = z + 7.5;
  return Math.sqrt(2 * Math.PI) * Math.pow(t, z + 0.5) * Math.exp(-t) * x;
}

function weibullScale(meanKts: number, k: number): number {
  return meanKts / gamma(1 + 1 / k);
}

function shareAbove(kts: number, c: number, k: number): number {
  return Math.exp(-Math.pow(kts / c, k));
}

/**
 * Shape k (within [K_MIN, K_MAX]) so a Weibull with this mean has `share15`
 * of its mass ≥ 15 kt. The share is not monotone in k (for a mean near
 * 12–15 kt it peaks inside the band), so a sign check at the two ends can
 * miss a root: scan the band, bisect the first bracket found, and fall back
 * to the scanned k with the smallest error. Null only for unusable inputs.
 */
export function fitWeibullK(meanKts: number, share15: number): number | null {
  if (!(meanKts > 0) || !(share15 > 0) || !(share15 < 1)) return null;
  const f = (k: number) => shareAbove(OLD_THRESHOLD_KTS, weibullScale(meanKts, k), k) - share15;
  const STEP = 0.05;
  let prevK = K_MIN;
  let prevF = f(prevK);
  let bestK = prevK;
  let bestErr = Math.abs(prevF);
  if (prevF === 0) return prevK;
  for (let k = K_MIN + STEP; k <= K_MAX + 1e-9; k += STEP) {
    const fk = f(k);
    if (Math.abs(fk) < bestErr) {
      bestErr = Math.abs(fk);
      bestK = k;
    }
    if (fk === 0) return k;
    if (prevF * fk < 0) {
      let lo = prevK;
      let hi = k;
      const flo = prevF;
      for (let i = 0; i < 40; i++) {
        const mid = (lo + hi) / 2;
        if (f(mid) * flo > 0) lo = mid;
        else hi = mid;
      }
      return (lo + hi) / 2;
    }
    prevK = k;
    prevF = fk;
  }
  return bestK;
}

/**
 * Hours/day ≥ 12 kt from hours/day ≥ 15 kt (10 h window), optionally the
 * month's mean knots. Never below the input; capped at the window/daylight.
 */
export function hours15To12(
  hours15: number,
  meanKts: number | null | undefined,
  latDeg: number,
  monthIdx: number,
): number {
  const cap = Math.min(daylightHoursAt(latDeg, monthIdx), WINDOW_HOURS);
  const h15 = Math.max(0, Math.min(hours15, WINDOW_HOURS));
  const share15 = h15 / WINDOW_HOURS;
  const mean = meanKts != null && Number.isFinite(meanKts) && meanKts > 0 ? meanKts : null;
  if (share15 <= 0 && mean == null) return 0;
  // A measured 0 h ≥ 15 kt is below the data's resolution (0.01 h/day over
  // 10 years), not proof of an empty tail: treat it as half a step so the
  // conversion stays continuous and monotone in the input.
  const p15 = Math.max(share15, 0.005);
  if (share15 >= 1) return Math.round(cap * 100) / 100;
  // k from the mean + share fit (clamped), scale from the share itself so the
  // result tracks the measured ≥ 15 kt hours: p12 = p15^((12/15)^k).
  const k = (mean != null ? fitWeibullK(mean, p15) : null) ?? FALLBACK_WEIBULL_K;
  const share12 = Math.pow(p15, Math.pow(RIDE_THRESHOLD_KTS / OLD_THRESHOLD_KTS, k));
  const h12 = Math.max(h15, Math.min(share12 * WINDOW_HOURS, cap));
  return Math.round(h12 * 100) / 100;
}
