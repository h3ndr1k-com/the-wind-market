import type { SportMode } from "@/components/providers/sport-mode-provider";
import type { GearType, UserProfile } from "@/types";
import { recommendedSizeRange, SIZING_WIND_COLUMNS } from "@/lib/sizing-tables";
import { SPORT_CONFIG } from "@/lib/sport-config";

const RIG_TYPE: Record<SportMode, GearType> = {
  kite: "kite",
  wing: "wing",
  windsurf: "windsurf_sail",
};

export function resolveRiderThreshold(
  sport: SportMode,
  profile: Pick<UserProfile, "weightKg" | "gear"> | null,
): { minWindKts: number; personalized: boolean } {
  const fallback = { minWindKts: SPORT_CONFIG[sport].minKts, personalized: false };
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

  for (const wind of SIZING_WIND_COLUMNS) {
    const [minSize, maxSize] = recommendedSizeRange(sport, weightKg, wind);
    if (sizes.some((size) => size >= minSize && size <= maxSize)) {
      return { minWindKts: wind, personalized: true };
    }
  }
  return fallback;
}
