// Cross-discipline rider-weight × wind-speed sizing tables.
//
// All sizes are starting-point recommendations for an intermediate
// freeride rider; beginners go +0.5 to +1.0 size, advanced/strong-water
// riders go -0.5. Per-spot conditions (gusty, choppy, wave) shift the
// answer further. Tables exist to put riders in the right neighborhood,
// not to be a substitute for local knowledge.
//
// Sources (verified 2026-05-14):
//   - Duotone Unit 2025 wing spec sheet
//   - Windance / MACkite / Poole Harbour shop guides
//   - Ezzy "What size wingfoil wing do I need?" guide
//   - FoilPla wing-foil gear calculator
//   - Watersport Geek / Surfertoday windsurf sail-size charts
//   - Kitestars / Windance kite-size charts
//
// Why this exists despite an existing sizeForWind() in quiver-recommendation:
// the old function ran a 70kg baseline table × linear weight scaling, which
// overshoots badly at the edges (a 95kg rider in 12kt wind → 19m kite,
// 9.5m wing, 11m sail — sizes that don't exist). Tables here are anchored
// per-weight to manufacturer data so the recommendation is realistic.

export type Discipline = "kite" | "wing" | "windsurf";
export type Skill = "beginner" | "intermediate" | "advanced";

export interface WindBand {
  /** inclusive min knots */
  minKt: number;
  /** inclusive max knots */
  maxKt: number;
  label: string;
}

export const WIND_BANDS: WindBand[] = [
  { minKt: 0, maxKt: 11, label: "Sub-planing" },
  { minKt: 12, maxKt: 15, label: "Light" },
  { minKt: 16, maxKt: 19, label: "Medium-light" },
  { minKt: 20, maxKt: 24, label: "Medium" },
  { minKt: 25, maxKt: 29, label: "Strong" },
  { minKt: 30, maxKt: 99, label: "Very strong" },
];

/** Rider weight buckets used by all three sports (kg). */
export const WEIGHT_BUCKETS_KG = [55, 65, 75, 85, 95, 105] as const;
export type WeightBucket = (typeof WEIGHT_BUCKETS_KG)[number];

type WindCol = 12 | 16 | 20 | 25 | 30;
export const SIZING_WIND_COLUMNS: readonly WindCol[] = [12, 16, 20, 25, 30];

// ─── KITESURFING ───────────────────────────────────────────────────────
// Formula reference: kite_m² ≈ rider_kg × 2.2 / wind_kt. Tables are
// TwinTip / freeride. Foilboards subtract ~2m².
// Sanity check: 70kg @ 17kt → 70×2.2/17 = 9.06m → table reads 9–10m. ✓

const KITE_SIZES_M2: Record<WeightBucket, Record<WindCol, [number, number]>> = {
  55:  { 12: [9, 11],  16: [7, 9],   20: [6, 7],   25: [4, 6],  30: [4, 5] },
  65:  { 12: [11, 13], 16: [8, 10],  20: [7, 8],   25: [5, 7],  30: [4, 6] },
  75:  { 12: [12, 14], 16: [9, 11],  20: [8, 9],   25: [6, 8],  30: [5, 7] },
  85:  { 12: [13, 15], 16: [10, 12], 20: [9, 10],  25: [7, 9],  30: [6, 7] },
  95:  { 12: [14, 17], 16: [11, 13], 20: [10, 11], 25: [8, 10], 30: [7, 8] },
  105: { 12: [15, 18], 16: [12, 14], 20: [11, 12], 25: [9, 11], 30: [8, 9] },
};

// ─── WING FOILING ──────────────────────────────────────────────────────
// Anchored to Duotone Unit 2025 chart at 80kg, then shifted ±0.5m² per
// 10kg from 80kg. Wing manufacturer wind ranges per size:
//   3.0m: 19–37 kt   5.0m: 10–25 kt
//   3.5m: 16–33 kt   5.5m:  9–22 kt
//   4.0m: 14–30 kt   6.0m:  8–20 kt
//   4.5m: 12–28 kt   6.5m:  7–18 kt
// Wings cap at ~7m for normal riders — 8m+ exists but is niche light-wind only.
// Sanity check: 70kg @ 18kt → table reads 5.0m, which sits squarely in the
// Duotone 5.0m's 10–25kt range. ✓

const WING_SIZES_M2: Record<WeightBucket, Record<WindCol, number>> = {
  55:  { 12: 4.5, 16: 4.0, 20: 3.5, 25: 3.0, 30: 2.5 },
  65:  { 12: 5.0, 16: 4.5, 20: 4.0, 25: 3.5, 30: 3.0 },
  75:  { 12: 5.5, 16: 5.0, 20: 4.5, 25: 4.0, 30: 3.5 },
  85:  { 12: 6.0, 16: 5.5, 20: 5.0, 25: 4.5, 30: 4.0 },
  95:  { 12: 6.5, 16: 6.0, 20: 5.5, 25: 5.0, 30: 4.0 },
  105: { 12: 7.0, 16: 6.5, 20: 6.0, 25: 5.0, 30: 4.5 },
};

// ─── WINDSURFING ───────────────────────────────────────────────────────
// Sail sizes for freeride / planing. Beginner / light-wind learners on
// daggerboard boards typically run smaller sails (4.0–5.5) regardless of
// wind — skill is the limiter, not power.
// Windsurf sails cap at ~9m for race; freeride caps near 8m. 10m+ sails
// exist for slalom/foil only.
// Sanity check: 75kg @ 18kt → table reads 6.5m, the canonical "first big
// sail" for a 130L freeride board. ✓

const WINDSURF_SAIL_M2: Record<WeightBucket, Record<WindCol, number>> = {
  55:  { 12: 5.5, 16: 5.0, 20: 4.5, 25: 4.0, 30: 3.5 },
  65:  { 12: 6.5, 16: 5.8, 20: 5.2, 25: 4.5, 30: 4.0 },
  75:  { 12: 7.5, 16: 6.5, 20: 5.8, 25: 5.0, 30: 4.5 },
  85:  { 12: 8.0, 16: 7.0, 20: 6.2, 25: 5.5, 30: 4.8 },
  95:  { 12: 8.5, 16: 7.5, 20: 6.5, 25: 5.8, 30: 5.0 },
  105: { 12: 9.0, 16: 8.0, 20: 7.0, 25: 6.2, 30: 5.5 },
};


export type LightWindRanges = Record<WeightBucket, Partial<Record<number, number>>>;

// Derived: lowest official weight-specific finder band, floored at product range min.
// Duotone Evo 2026 (Twintip): https://www.duotonesports.com/en/products/duotone-evo-2026-44260-3003
// Duotone Unit 2026 (both height choices agree): https://www.duotonesports.com/en/products/duotone-unit-2026-42260-3519
// Verified 2026-10-15. Missing size/weight cells fall back to comfort; no interpolation.
export const KITE_LIGHT_WIND_RANGE: LightWindRanges = {
  55: { 5: 28, 6: 22, 8: 17, 10: 13, 11: 12 },
  65: { 5: 34, 6: 28, 7: 22, 9: 17, 11: 12, 12: 11 },
  75: { 6: 34, 7: 28, 8: 22, 10: 17, 12: 11, 13: 10 },
  85: { 7: 34, 8: 28, 9: 22, 11: 17, 13: 10 },
  95: { 8: 34, 9: 28, 10: 22, 12: 17, 13: 11 },
  105: { 10: 34, 11: 28, 12: 22, 13: 17 },
};

export const WING_LIGHT_WIND_RANGE: LightWindRanges = {
  55: { 2: 28, 3: 22, 3.5: 17, 4.5: 12, 5: 10 },
  65: { 2: 34, 2.5: 28, 3: 22, 4: 17, 5: 11, 5.5: 9 },
  75: { 2.5: 34, 3: 28, 3.5: 22, 4.5: 17, 5.5: 11, 6: 8 },
  85: { 2.5: 34, 3: 28, 4: 22, 5: 17, 6: 11 },
  95: { 3: 34, 3.5: 28, 4.5: 22, 5.5: 17 },
  105: { 3.5: 34, 4: 28, 5: 22, 6: 17 },
};

// Fallback: no verified complete freeride size × weight wind-range chart.
// https://www.duotonesports.com/en/windsurfing/stories/building-the-ultimate-freeride-quiver
export const WINDSURF_LIGHT_WIND_RANGE: LightWindRanges = {
  55: {}, 65: {}, 75: {}, 85: {}, 95: {}, 105: {},
};

// ─── Helpers ───────────────────────────────────────────────────────────

export function recommendedSizeRange(
  discipline: Discipline,
  weightKg: number,
  windKt: WindCol,
): readonly [number, number] {
  const weight = snapWeight(weightKg);
  if (discipline === "kite") return KITE_SIZES_M2[weight][windKt];
  const size = discipline === "wing"
    ? WING_SIZES_M2[weight][windKt]
    : WINDSURF_SAIL_M2[weight][windKt];
  return [size, size];
}

/** Snap an arbitrary weight (kg) to the nearest bucket. Ties resolve to
 *  the LARGER bucket — over-powered is safer than under-powered (you can
 *  depower a too-big rig; you can't make a too-small one bigger). */
export function snapWeight(kg: number): WeightBucket {
  let best: WeightBucket = WEIGHT_BUCKETS_KG[0];
  let bestDist = Math.abs(best - kg);
  for (const b of WEIGHT_BUCKETS_KG) {
    const d = Math.abs(b - kg);
    if (d <= bestDist) {
      best = b;
      bestDist = d;
    }
  }
  return best;
}

/** Snap an arbitrary wind speed (kt) to the chart column. Round-half-DOWN
 *  at column midpoints (18kt → 16 column, not 20). Lighter-wind column =
 *  bigger gear = the conservative, canonical recommendation at boundaries
 *  (e.g. "first big sail" at 18kt for a 75kg freerider → 6.5m). */
export function snapWind(kt: number): WindCol {
  if (kt <= 14) return 12;
  if (kt <= 18) return 16;
  if (kt <= 22) return 20;
  if (kt <= 27) return 25;
  return 30;
}

/** Find which wind band a given wind speed falls in. */
export function windBandFor(kt: number): WindBand {
  return WIND_BANDS.find((b) => kt >= b.minKt && kt <= b.maxKt) ?? WIND_BANDS[0];
}

/** Apply a skill adjustment to a recommended sail/wing size.
 *  Kite: beginner +1.0, advanced -0.5.
 *  Wing: beginner +0.5, advanced -0.5.
 *  Windsurf: beginner capped at 5.5m (skill is the limiter on learner kit),
 *  advanced -0.5. */
export function applySkillAdjustment(
  sizeM2: number,
  skill: Skill,
  discipline: Discipline,
): number {
  if (discipline === "kite") {
    if (skill === "beginner") return sizeM2 + 1.0;
    if (skill === "advanced") return sizeM2 - 0.5;
  }
  if (discipline === "wing") {
    if (skill === "beginner") return sizeM2 + 0.5;
    if (skill === "advanced") return sizeM2 - 0.5;
  }
  if (discipline === "windsurf") {
    if (skill === "beginner") return Math.min(sizeM2, 5.5);
    if (skill === "advanced") return sizeM2 - 0.5;
  }
  return sizeM2;
}

/** Wing-board volume (litres).
 *  Beginner: weight + 30–40L (stable).
 *  Intermediate freeride: weight + 5–15L.
 *  Advanced surf/freestyle: weight − 10 to +5. */
export function wingBoardVolumeL(weightKg: number, skill: Skill): number {
  if (skill === "beginner") return weightKg + 40;
  if (skill === "intermediate") return weightKg + 10;
  return Math.max(weightKg - 5, 40);
}

/** Windsurf board volume (litres).
 *  Beginner: weight + 80–100L (stable + daggerboard).
 *  Intermediate planing: weight + 30–50L.
 *  Advanced wave/slalom: weight + 0–20L. */
export function windsurfBoardVolumeL(weightKg: number, skill: Skill): number {
  if (skill === "beginner") return weightKg + 90;
  if (skill === "intermediate") return weightKg + 40;
  return weightKg + 10;
}

/** Look up the recommended primary-rig size for a discipline given rider
 *  weight, wind speed, and skill level.
 *
 *  Returns the size (in m²) plus the wind-band label so callers can render
 *  "5.0m wing · Light wind" without a second lookup.
 *
 *  Kite returns the HIGH end of the bracket — riders prefer slight overpower
 *  on a single-kite recommendation. Wing/windsurf return the single per-band
 *  size from manufacturer charts. */
export function recommend(
  discipline: Discipline,
  weightKg: number,
  windKt: number,
  skill: Skill = "intermediate",
): { size: number; band: WindBand } {
  const w = snapWeight(weightKg);
  const k = snapWind(windKt);
  const band = windBandFor(windKt);

  let size: number;
  if (discipline === "kite") {
    size = KITE_SIZES_M2[w][k][1]; // high end
  } else if (discipline === "wing") {
    size = WING_SIZES_M2[w][k];
  } else {
    size = WINDSURF_SAIL_M2[w][k];
  }

  return { size: applySkillAdjustment(size, skill, discipline), band };
}
