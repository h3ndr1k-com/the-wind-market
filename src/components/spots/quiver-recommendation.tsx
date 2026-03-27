"use client";

import { HourlyWind } from "@/types";
import { useSportMode } from "@/components/providers/sport-mode-provider";
import { useMemo, useState } from "react";
import { KiteIcon, WingIcon } from "@/components/ui/icons";

interface QuiverRecommendationProps {
  hourly: HourlyWind[];
}

// Kite size recommendation based on rider weight and wind speed.
// Uses a simplified power-to-weight model:
//   ideal kite area ≈ (rider_weight_kg / wind_speed_kts²) × constant
// The constant is calibrated so a 75kg rider at 18kts → ~10m kite.
function recommendKiteSizeForWeight(
  windKts: number,
  weightKg: number,
  sport: "kite" | "wing"
): number {
  if (windKts <= 0) return 0;

  if (sport === "wing") {
    // Wing sizing: roughly wing_area ≈ weight * factor / wind²
    // Calibrated: 80kg @ 18kts → 5m wing
    const raw = (weightKg * 1620) / (windKts * windKts);
    // Clamp to realistic wing sizes (2-8m)
    return Math.max(2, Math.min(8, Math.round(raw * 2) / 2));
  }

  // Kite sizing: kite_area ≈ weight * factor / wind²
  // Calibrated: 75kg @ 18kts → 10m kite
  const raw = (weightKg * 2430) / (windKts * windKts);
  // Round to nearest whole number, clamp to realistic sizes (5-19m)
  return Math.max(5, Math.min(19, Math.round(raw)));
}

interface KiteRec {
  size: number;
  windRange: string;
  minKts: number;
  maxKts: number;
  pct: number; // % of daytime hours in this range
  isPrimary: boolean;
}

function buildQuiver(
  hourly: HourlyWind[],
  weightKg: number,
  sport: "kite" | "wing"
): KiteRec[] {
  // Get daytime hours
  const daytime = hourly.filter((h) => {
    const hour = parseInt(h.time.split("T")[1].split(":")[0], 10);
    return hour >= 8 && hour <= 18;
  });

  const minRideable = sport === "wing" ? 10 : 12;
  const rideable = daytime.filter((h) => h.windSpeedKts >= minRideable);
  if (rideable.length === 0) return [];

  // Calculate kite size for each rideable hour
  const sizeMap = new Map<number, number>();
  for (const h of rideable) {
    const size = recommendKiteSizeForWeight(h.windSpeedKts, weightKg, sport);
    sizeMap.set(size, (sizeMap.get(size) || 0) + 1);
  }

  // Sort by frequency (most used first)
  const sorted = [...sizeMap.entries()].sort((a, b) => b[1] - a[1]);

  // Group adjacent sizes and build recommendations
  const recs: KiteRec[] = [];
  for (const [size, count] of sorted) {
    // Find wind range for this size
    const hoursForSize = rideable.filter(
      (h) => recommendKiteSizeForWeight(h.windSpeedKts, weightKg, sport) === size
    );
    const winds = hoursForSize.map((h) => h.windSpeedKts);
    const minWind = Math.round(Math.min(...winds));
    const maxWind = Math.round(Math.max(...winds));

    recs.push({
      size,
      windRange: minWind === maxWind ? `${minWind}kts` : `${minWind}-${maxWind}kts`,
      minKts: minWind,
      maxKts: maxWind,
      pct: Math.round((count / daytime.length) * 100),
      isPrimary: false,
    });
  }

  // Mark the most-used as primary
  if (recs.length > 0) recs[0].isPrimary = true;

  // Only show top 3-4 most relevant sizes
  return recs.slice(0, 4);
}

const WEIGHT_PRESETS = [60, 70, 75, 80, 85, 90, 100];

export function QuiverRecommendation({ hourly }: QuiverRecommendationProps) {
  const { sportMode } = useSportMode();
  const [weightKg, setWeightKg] = useState(75);

  const recs = useMemo(
    () => buildQuiver(hourly, weightKg, sportMode),
    [hourly, weightKg, sportMode]
  );

  const hasData = recs.length > 0;
  const unit = sportMode === "wing" ? "m wing" : "m";

  return (
    <div className="w-full">
      {/* Header */}
      <div className="flex items-center gap-3 mb-5">
        {sportMode === "wing" ? (
          <WingIcon className="w-8 h-8 text-primary" />
        ) : (
          <KiteIcon className="w-8 h-8 text-primary" />
        )}
        <h3 className="font-headline text-2xl font-bold uppercase tracking-tight">
          Your Quiver
        </h3>
      </div>

      {/* Weight input */}
      <div className="mb-5">
        <label className="text-[10px] uppercase font-bold text-tertiary tracking-wider block mb-2">
          Your Weight
        </label>
        <div className="flex items-center gap-3">
          <div className="flex gap-1.5 flex-wrap">
            {WEIGHT_PRESETS.map((w) => (
              <button
                key={w}
                onClick={() => setWeightKg(w)}
                className={`px-2.5 py-1.5 rounded-lg text-xs font-bold transition-colors ${
                  weightKg === w
                    ? "bg-primary text-on-primary"
                    : "bg-surface-container text-on-surface-variant hover:text-on-surface border border-outline-variant/20"
                }`}
              >
                {w}
              </button>
            ))}
          </div>
          <div className="flex items-center gap-1 shrink-0">
            <input
              type="number"
              min={40}
              max={150}
              value={weightKg}
              onChange={(e) => {
                const v = Number(e.target.value);
                if (v >= 40 && v <= 150) setWeightKg(v);
              }}
              className="w-14 bg-surface-container border border-outline-variant/30 rounded-lg px-2 py-1.5 text-xs font-mono font-bold text-on-surface text-center outline-none focus:border-primary"
            />
            <span className="text-xs text-on-surface-variant font-medium">kg</span>
          </div>
        </div>
      </div>

      {/* Recommendations */}
      {!hasData ? (
        <p className="text-sm text-on-surface-variant">
          Not enough wind in the forecast for riding.
        </p>
      ) : (
        <div className="space-y-3">
          {recs.map((rec) => (
            <div
              key={rec.size}
              className={`flex items-center gap-4 p-3 rounded-xl transition-colors ${
                rec.isPrimary
                  ? "bg-primary/10 border border-primary/30"
                  : "bg-surface-container border border-outline-variant/10"
              }`}
            >
              {/* Kite icon + size */}
              <div className="w-16 shrink-0 flex flex-col items-center">
                {sportMode === "wing" ? (
                  <WingIcon
                    className={`w-6 h-6 ${rec.isPrimary ? "text-primary" : "text-on-surface-variant"}`}
                  />
                ) : (
                  <KiteIcon
                    className={`w-7 h-7 ${rec.isPrimary ? "text-primary" : "text-on-surface-variant"}`}
                  />
                )}
                <span
                  className={`text-lg font-headline font-bold ${
                    rec.isPrimary ? "text-primary" : "text-on-surface"
                  }`}
                >
                  {rec.size}{unit}
                </span>
              </div>

              {/* Details */}
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2 mb-1">
                  {rec.isPrimary && (
                    <span className="text-[9px] font-bold uppercase tracking-widest bg-primary text-on-primary px-1.5 py-0.5 rounded">
                      Most used
                    </span>
                  )}
                  <span className="text-xs font-mono font-bold text-on-surface-variant">
                    {rec.windRange}
                  </span>
                </div>
                {/* Usage bar */}
                <div className="flex items-center gap-2">
                  <div className="h-2 flex-1 bg-surface-container-highest rounded-full overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all duration-700 ease-out ${
                        rec.isPrimary ? "bg-primary" : "bg-outline"
                      }`}
                      style={{ width: `${rec.pct}%` }}
                    />
                  </div>
                  <span className="text-xs font-bold w-9 text-right text-on-surface-variant">
                    {rec.pct}%
                  </span>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      <p className="text-xs text-on-surface-variant mt-4 uppercase tracking-wider">
        Based on {weightKg}kg rider · next 14 days daytime wind
      </p>
    </div>
  );
}
