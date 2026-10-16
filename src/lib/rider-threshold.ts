import type { SportMode } from "@/components/providers/sport-mode-provider";
import type { GearType, UserProfile } from "@/types";
import {
  recommendedSizeRange, SIZING_WIND_COLUMNS, snapWeight,
  KITE_LIGHT_WIND_RANGE, WING_LIGHT_WIND_RANGE, WINDSURF_LIGHT_WIND_RANGE,
} from "@/lib/sizing-tables";
import { SPORT_CONFIG } from "@/lib/sport-config";

const RIG_TYPE: Record<SportMode, GearType> = {
  kite: "kite",
  wing: "wing",
  windsurf: "windsurf_sail",
};

export interface RiderThreshold {
  comfortMinKts: number;
  lightWindMinKts: number;
  personalized: boolean;
}

const LIGHT_WIND_RANGE = {
  kite: KITE_LIGHT_WIND_RANGE,
  wing: WING_LIGHT_WIND_RANGE,
  windsurf: WINDSURF_LIGHT_WIND_RANGE,
};

export function resolveRiderThreshold(
  sport: SportMode,
  profile: Pick<UserProfile, "weightKg" | "gear"> | null,
): RiderThreshold {
  const defaultMin = SPORT_CONFIG[sport].minKts;
  const fallback = { comfortMinKts: defaultMin, lightWindMinKts: defaultMin, personalized: false };
  const weightKg = profile?.weightKg;
  if (!profile || weightKg == null || !Number.isFinite(weightKg) || weightKg <= 0) {
    return fallback;
  }

  const sizes = profile.gear
    .filter((item) => item.type === RIG_TYPE[sport])
    .map((item) => {
      const match = item.size.trim().match(/^(\d+(?:\.\d+)?)\s*(?:m(?:2|²)?|m\^2)?$/i);
      return match ? Number(match[1]) : NaN;
    })
    .filter((size) => Number.isFinite(size) && size > 0);

  const minima = sizes.flatMap((size) => {
    const comfort = SIZING_WIND_COLUMNS.find((wind) => {
      const [minSize, maxSize] = recommendedSizeRange(sport, weightKg, wind);
      return size >= minSize && size <= maxSize;
    });
    const vendorLight = LIGHT_WIND_RANGE[sport][snapWeight(weightKg)][size];
    if (comfort == null && vendorLight == null) return [];
    const comfortMinKts = comfort ?? Math.max(defaultMin, vendorLight!);
    return [{
      comfortMinKts,
      lightWindMinKts: Math.min(comfortMinKts, vendorLight ?? comfortMinKts),
    }];
  });
  if (minima.length === 0) return fallback;
  return {
    comfortMinKts: Math.min(...minima.map((minimum) => minimum.comfortMinKts)),
    lightWindMinKts: Math.min(...minima.map((minimum) => minimum.lightWindMinKts)),
    personalized: true,
  };
}

export function riderSessionLabel(
  threshold: RiderThreshold,
  forecastKts: number | null,
): string | null {
  if (!threshold.personalized || forecastKts == null || !Number.isFinite(forecastKts)) return null;
  if (forecastKts < threshold.lightWindMinKts) return null;
  return forecastKts < threshold.comfortMinKts
    ? `Light-wind session · ${Math.round(forecastKts)}kt`
    : `Tuned for your quiver · ${threshold.lightWindMinKts}+ kts`;
}
