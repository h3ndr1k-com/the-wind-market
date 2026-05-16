// Wind speed unit conversion + display formatting.
//
// Internal storage is always KNOTS (the kiter native unit and what Open-Meteo
// gives us in `wind_speed_10m` after our conversion in wind-api.ts). Display
// sites should call formatWindSpeed(kts, unit) to render in the user's chosen
// unit from Profile > Preferences.

import { WindSpeedUnit } from "@/types";

// Exact ISO conversion factors. 1 knot = 1.852 km/h = 1.15078 mph (0.514444 m/s
// for future m/s support).
const KNOT_TO_MPH = 1.15078;
const KNOT_TO_KMH = 1.852;
const KNOT_TO_MS = 0.514444;

// Beaufort scale upper bounds in knots (force 0 = up to 1 kt, force 1 = up to 3,
// etc.). Source: WMO scale. We pick the highest force whose upper bound is
// still above the input. Anything ≥ 64 kts is hurricane force (12).
const BEAUFORT_UPPER_KTS = [1, 3, 6, 10, 16, 21, 27, 33, 40, 47, 55, 63];

function knotsToBeaufort(kts: number): number {
  for (let f = 0; f < BEAUFORT_UPPER_KTS.length; f++) {
    if (kts <= BEAUFORT_UPPER_KTS[f]) return f;
  }
  return 12;
}

export function convertWindSpeed(kts: number, unit: WindSpeedUnit): number {
  switch (unit) {
    case "knots":
      return kts;
    case "mph":
      return kts * KNOT_TO_MPH;
    case "kmh":
      return kts * KNOT_TO_KMH;
    case "ms":
      return kts * KNOT_TO_MS;
    case "beaufort":
      return knotsToBeaufort(kts);
  }
}

// Short suffix used in compact UI (chips, axis labels, slider knobs).
export function windUnitSuffix(unit: WindSpeedUnit): string {
  switch (unit) {
    case "knots":
      return "kts";
    case "mph":
      return "mph";
    case "kmh":
      return "km/h";
    case "ms":
      return "m/s";
    case "beaufort":
      return "Bft";
  }
}

// Long-form name used in settings labels.
export function windUnitName(unit: WindSpeedUnit): string {
  switch (unit) {
    case "knots":
      return "Knots";
    case "mph":
      return "Miles per hour";
    case "kmh":
      return "Kilometers per hour";
    case "ms":
      return "Meters per second";
    case "beaufort":
      return "Beaufort scale";
  }
}

// "18 kts", "21 mph", "33 km/h", "5 Bft". Whole-number rounding is correct
// for all units at kiteable speeds — fractional precision adds noise without
// improving the read at a glance.
export function formatWindSpeed(kts: number, unit: WindSpeedUnit): string {
  return `${Math.round(convertWindSpeed(kts, unit))} ${windUnitSuffix(unit)}`;
}
