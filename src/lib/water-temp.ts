import WATER_TEMPS from "./spot-water-temps.generated.json";

// Monthly mean sea-surface temperature per spot (°C), NOAA OI SST V2 High
// Resolution, long-term mean 1991–2020, nearest ocean cell within 50 km.
// Built by scripts/build_water_temps.py. Lakes and inland spots have no
// entry and never show a badge.
//
// Thresholds decided by Hendrik on 11 Dec 2026: "cold" below 15 °C, "very
// cold" below 10 °C. The badge is informational only and must not change any
// ranking (guarded by water-temp.test.ts: no ranking module imports this file).
export const COLD_WATER_C = 15;
export const VERY_COLD_WATER_C = 10;

export type ColdWaterLevel = "cold" | "very-cold";

const TEMPS = WATER_TEMPS as Record<string, number[]>;

/** Mean water temperature for a spot and month index (0 = January), or null. */
export function waterTempC(spotId: string, monthIdx: number): number | null {
  const t = TEMPS[spotId]?.[monthIdx];
  return typeof t === "number" && Number.isFinite(t) ? t : null;
}

export function coldWaterLevel(tempC: number | null): ColdWaterLevel | null {
  if (tempC == null) return null;
  if (tempC < VERY_COLD_WATER_C) return "very-cold";
  if (tempC < COLD_WATER_C) return "cold";
  return null;
}

export function coldWaterBadge(
  spotId: string,
  monthIdx: number,
): { level: ColdWaterLevel; label: string; tempC: number } | null {
  const tempC = waterTempC(spotId, monthIdx);
  const level = coldWaterLevel(tempC);
  if (!level || tempC == null) return null;
  return {
    level,
    tempC,
    label: `${level === "very-cold" ? "Very cold water" : "Cold water"} · ${Math.round(tempC)}°C`,
  };
}
