// Per-sport thresholds and labels. Single source of truth — when adding a new
// sport, update this file and the UI toggle, then everything else follows.
//
// Rationale for numbers:
//   - minKts: the lowest wind speed at which a session becomes worthwhile.
//     Below this, the spot doesn't count as "kiteable/wingable/sailable" for
//     the day-of ranking.
//   - effectiveBonusKts: how many knots to ADD to measured wind when scoring.
//     Wings and windsurf sails accelerate riders past wind speed (upwind course,
//     pumping, foil glide), so their effective speed is higher than plain wind.
//   - sweetSpot: the range where the sport feels easiest. Drives scoring peak.
//   - highTolerance: max wind where a skilled rider still rides. Kites get
//     overpowered earliest; windsurfers scale down sails and keep going.
//
// These numbers are tuned by Hendrik's kiting experience + standard windsurf
// sizing charts. Feel free to re-tune — just keep the shape.

import { SportMode } from "@/components/providers/sport-mode-provider";

export interface SportConfig {
  label: string;
  verb: string;           // e.g. "kiteable" / "wingable" / "sailable"
  minKts: number;         // threshold for "kiteable hour"
  effectiveBonusKts: number;
  sweetSpot: [number, number];
  highTolerance: number;
}

export const SPORT_CONFIG: Record<SportMode, SportConfig> = {
  kite: {
    label: "Kite",
    verb: "kiteable",
    minKts: 12,
    effectiveBonusKts: 0,
    sweetSpot: [18, 25],
    highTolerance: 35,
  },
  wing: {
    label: "Wing Foil",
    verb: "wingable",
    minKts: 12,
    effectiveBonusKts: 2,   // foils accelerate past wind speed
    sweetSpot: [15, 22],
    highTolerance: 30,
  },
  windsurf: {
    label: "Windsurf",
    verb: "sailable",
    minKts: 12,             // light-wind longboards start around here
    effectiveBonusKts: 0,
    sweetSpot: [18, 28],    // freeride blast range
    highTolerance: 40,      // speed/wave sailors keep riding well past kite limits
  },
};

export function sportConfig(mode: SportMode): SportConfig {
  return SPORT_CONFIG[mode];
}

// Convenience: threshold in knots used across the app for "is this hour rideable"
export function minKtsFor(mode: SportMode): number {
  return SPORT_CONFIG[mode].minKts;
}
