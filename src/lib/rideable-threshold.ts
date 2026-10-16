// Sport-aware rideable-wind floor for Find Deals ranking / riding-time %.
//
// Product intent (Hendrik): kite foilers, wing riders, and windsurfers are
// happy with less wind than twin-tip kiters. Deals must use that floor —
// not a kite-only 15 kt default — so switching to Wing Foil unlocks 8–12 kt
// spots when gear (or sport baseline) allows.
//
// Two layers:
//   1. Sport baseline — SPORT_CONFIG[mode].minKts (kite 15, wing/windsurf 12)
//      when the user has no size-bearing gear for the *active* sport.
//   2. Quiver — lowest comfortable min-wind among gear for that sport.
//      Larger / lighter-wind pieces pull the floor down (wing 6m → ~8 kt).
//
// Intentionally separate from URL `min_wind` (peak-wind hard floor in filters).

import type { SportMode } from "@/components/providers/sport-mode-provider";
import type { GearItem, GearType } from "@/types";
import { SPORT_CONFIG } from "@/lib/sport-config";

/** Size-bearing gear type for each sport (boards/foils don't set wind floor). */
export function gearTypeForSport(sport: SportMode): GearType {
  if (sport === "wing") return "wing";
  if (sport === "windsurf") return "windsurf_sail";
  return "kite";
}

// Comfortable (not just flyable) minimum wind per kite size.
// Lower bound of the sweet spot — not the absolute flyable edge.
// Keys match common profile strings ("12m"); numeric fallback uses sizeM.
export const KITE_MIN_WIND_KTS: Record<string, number> = {
  "5m": 28,
  "6m": 26,
  "7m": 24,
  "8m": 22,
  "9m": 20,
  "10m": 18,
  "11m": 16,
  "12m": 15,
  "13m": 14,
  "14m": 13,
  "15m": 12,
  "16m": 11,
  "17m": 10,
  "18m": 9,
};

// Wing manufacturer low-ends (Duotone Unit / sizing-tables.ts comments):
//   3.0m: 19–37 · 3.5m: 16–33 · 4.0m: 14–30 · 4.5m: 12–28
//   5.0m: 10–25 · 5.5m:  9–22 · 6.0m:  8–20 · 6.5m:  7–18
// Comfortable floors use those lows, floored at 8 kt for large light-wind /
// foil wings (product: light wing ≈ 8–10 range; sport baseline is 12).
export const WING_MIN_WIND_KTS: Record<string, number> = {
  "3m": 19,
  "3.0m": 19,
  "3.5m": 16,
  "4m": 14,
  "4.0m": 14,
  "4.5m": 12,
  "5m": 10,
  "5.0m": 10,
  "5.5m": 9,
  "6m": 8,
  "6.0m": 8,
  "6.5m": 8,
  "7m": 8,
  "7.0m": 8,
};

// Windsurf freeride / foil sail floors — larger sails plane earlier.
// Mid-quiver (~7m) aligns with sport minKts=12; big freeride/foil (~8–9m)
// unlocks ~8–10 kt; small wave sails need more wind.
export const WINDSURF_MIN_WIND_KTS: Record<string, number> = {
  "4m": 22,
  "4.0m": 22,
  "4.5m": 20,
  "4.7m": 19,
  "5m": 18,
  "5.0m": 18,
  "5.5m": 16,
  "6m": 14,
  "6.0m": 14,
  "6.5m": 13,
  "7m": 12,
  "7.0m": 12,
  "7.5m": 11,
  "8m": 10,
  "8.0m": 10,
  "8.5m": 9,
  "9m": 8,
  "9.0m": 8,
};

/** [sizeM², minKts] ascending by size — used when the size string isn't an exact table key. */
const KITE_SIZE_STEPS: ReadonlyArray<readonly [number, number]> = [
  [5, 28],
  [6, 26],
  [7, 24],
  [8, 22],
  [9, 20],
  [10, 18],
  [11, 16],
  [12, 15],
  [13, 14],
  [14, 13],
  [15, 12],
  [16, 11],
  [17, 10],
  [18, 9],
];

const WING_SIZE_STEPS: ReadonlyArray<readonly [number, number]> = [
  [3.0, 19],
  [3.5, 16],
  [4.0, 14],
  [4.5, 12],
  [5.0, 10],
  [5.5, 9],
  [6.0, 8],
  [6.5, 8],
  [7.0, 8],
];

const WINDSURF_SIZE_STEPS: ReadonlyArray<readonly [number, number]> = [
  [4.0, 22],
  [4.5, 20],
  [5.0, 18],
  [5.5, 16],
  [6.0, 14],
  [6.5, 13],
  [7.0, 12],
  [7.5, 11],
  [8.0, 10],
  [8.5, 9],
  [9.0, 8],
];

function stringTableFor(sport: SportMode): Record<string, number> {
  if (sport === "wing") return WING_MIN_WIND_KTS;
  if (sport === "windsurf") return WINDSURF_MIN_WIND_KTS;
  return KITE_MIN_WIND_KTS;
}

function stepsFor(sport: SportMode): ReadonlyArray<readonly [number, number]> {
  if (sport === "wing") return WING_SIZE_STEPS;
  if (sport === "windsurf") return WINDSURF_SIZE_STEPS;
  return KITE_SIZE_STEPS;
}

/** Parse free-form size ("12m", "10", "5.5m²") into m². */
export function parseGearSizeM(raw: string): number | null {
  const m = raw.match(/(\d+(?:\.\d+)?)/);
  if (!m) return null;
  const n = parseFloat(m[1]);
  return Number.isFinite(n) && n > 0 ? n : null;
}

/** Nearest size-step min-wind (ties prefer the larger sail / lower floor). */
export function minWindForSizeM(sport: SportMode, sizeM: number): number {
  const steps = stepsFor(sport);
  let best = steps[0]!;
  let bestDist = Math.abs(best[0] - sizeM);
  for (const step of steps) {
    const d = Math.abs(step[0] - sizeM);
    if (d < bestDist || (d === bestDist && step[0] > best[0])) {
      best = step;
      bestDist = d;
    }
  }
  return best[1];
}

/** Comfortable min-wind for one gear size string, or null if unparseable. */
export function minWindForGearSize(
  sport: SportMode,
  size: string,
): number | null {
  const trimmed = size.trim().toLowerCase();
  if (!trimmed) return null;
  const exact = stringTableFor(sport)[trimmed];
  if (exact != null) return exact;
  // Normalize "12" / "12M" → try "12m"
  const asM = trimmed.endsWith("m") ? trimmed : `${trimmed}m`;
  const viaM = stringTableFor(sport)[asM];
  if (viaM != null) return viaM;
  const sizeM = parseGearSizeM(trimmed);
  if (sizeM == null) return null;
  return minWindForSizeM(sport, sizeM);
}

export interface RideableThresholdResult {
  /** Floor used by kiteable-hours % / deals ranking. */
  threshold: number;
  /**
   * Lowest gear-derived floor for the active sport, or null when no relevant
   * size-bearing gear — callers use this for the "Tuned for your quiver" banner.
   */
  quiverMinWind: number | null;
}

/**
 * Rideable-wind threshold for Find Deals.
 *
 * - Filters gear to the active sport only (kite gear ignored in wing mode).
 * - With relevant gear: threshold = min(size→minKts over that quiver).
 * - Without: threshold = SPORT_CONFIG[sport].minKts.
 */
export function rideableThresholdFor(
  sportMode: SportMode,
  gear: ReadonlyArray<Pick<GearItem, "type" | "size">>,
): RideableThresholdResult {
  const wanted = gearTypeForSport(sportMode);
  const mins: number[] = [];
  for (const g of gear) {
    if (g.type !== wanted) continue;
    const min = minWindForGearSize(sportMode, g.size);
    if (min != null) mins.push(min);
  }
  const quiverMinWind = mins.length > 0 ? Math.min(...mins) : null;
  const threshold = quiverMinWind ?? SPORT_CONFIG[sportMode].minKts;
  return { threshold, quiverMinWind };
}
