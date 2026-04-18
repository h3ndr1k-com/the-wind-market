// Helpers for working with wind direction vs. a spot's usable wind arc.
//
// Wind direction in meteorology = the direction wind BLOWS FROM. A spot with
// usableDirections = ["NE", "E", "SE"] is rideable when wind comes FROM those
// compass buckets. Wind FROM the spot's land side is offshore and unsafe.

import { CompassDirection, KiteSpot } from "@/types";

const ORDER: CompassDirection[] = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"];

export function degToCompass(deg: number): CompassDirection {
  // Normalize to 0-359, each bucket is 45° centered on its bearing.
  const n = ((deg % 360) + 360) % 360;
  const idx = Math.round(n / 45) % 8;
  return ORDER[idx];
}

/**
 * Decide whether a wind direction is safely rideable at this spot.
 *  - "onshore"  — wind direction in spot's usable arc (inside ±67.5° of shoreNormal)
 *  - "side"     — borderline bucket; still rideable but more care
 *  - "offshore" — direction is NOT in usable arc → dangerous, don't go
 *  - "unknown"  — no direction data for this spot
 */
export type DirectionVerdict = "onshore" | "side" | "offshore" | "unknown";

export function directionVerdict(
  spot: Pick<KiteSpot, "usableDirections" | "shoreNormalDeg">,
  windFromDeg: number
): DirectionVerdict {
  if (!spot.usableDirections || spot.usableDirections.length === 0) return "unknown";
  const bucket = degToCompass(windFromDeg);
  if (!spot.usableDirections.includes(bucket)) return "offshore";
  // If we also know shoreNormal, we can distinguish onshore vs side-on.
  if (typeof spot.shoreNormalDeg === "number") {
    let delta = Math.abs(windFromDeg - spot.shoreNormalDeg) % 360;
    if (delta > 180) delta = 360 - delta;
    // Wind FROM shoreNormal means blowing INTO the land from the water = onshore.
    return delta <= 45 ? "onshore" : "side";
  }
  return "side";
}

/**
 * Score multiplier applied to a forecast hour's wind-speed score based on
 * direction usability. Offshore → heavily penalized, onshore → full credit.
 * Unknown (no data yet) → neutral 1.0 so existing spots score the same as
 * before the data merge.
 */
export function directionMultiplier(verdict: DirectionVerdict): number {
  switch (verdict) {
    case "onshore": return 1.0;
    case "side": return 0.95;
    case "offshore": return 0.15;  // not zero — some "offshore" is still side-offshore
    case "unknown": return 1.0;
  }
}
