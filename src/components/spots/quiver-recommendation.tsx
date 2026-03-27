"use client";

import { HourlyWind } from "@/types";
import { useSportMode } from "@/components/providers/sport-mode-provider";
import { useMemo, useState } from "react";
import { KiteIcon, WingIcon } from "@/components/ui/icons";

interface QuiverRecommendationProps {
  hourly: HourlyWind[];
}

// ── Kite size lookup table ──
// Reference sizes for a 70kg rider at various wind speeds.
// Source: common industry sizing charts, calibrated to user feedback.
const KITE_TABLE_70KG: [number, number][] = [
  // [windKts, kiteSize_m]
  [12, 15],
  [15, 12],
  [19, 10],
  [22, 9],
  [25, 8],
  [28, 7],
  [32, 6],
  [36, 5],
];

// Wing reference for 70kg
const WING_TABLE_70KG: [number, number][] = [
  [12, 7],
  [15, 6],
  [18, 5],
  [22, 4.5],
  [25, 4],
  [30, 3.5],
  [35, 3],
];

function interpolateTable(table: [number, number][], windKts: number): number {
  if (windKts <= table[0][0]) return table[0][1];
  if (windKts >= table[table.length - 1][0]) return table[table.length - 1][1];

  for (let i = 0; i < table.length - 1; i++) {
    const [w1, s1] = table[i];
    const [w2, s2] = table[i + 1];
    if (windKts >= w1 && windKts < w2) {
      const t = (windKts - w1) / (w2 - w1);
      return s1 + t * (s2 - s1);
    }
  }
  return table[table.length - 1][1];
}

function recommendKiteSizeForWeight(
  windKts: number,
  weightKg: number,
  sport: "kite" | "wing"
): number {
  if (windKts <= 0) return 0;

  const table = sport === "wing" ? WING_TABLE_70KG : KITE_TABLE_70KG;
  const baseSize = interpolateTable(table, windKts);

  // Scale by weight ratio — heavier rider needs proportionally more sail area
  const scaled = baseSize * (weightKg / 70);

  if (sport === "wing") {
    // Round to nearest 0.5m, clamp 2-8m
    return Math.max(2, Math.min(8, Math.round(scaled * 2) / 2));
  }

  // Kite: round to nearest whole meter, clamp 5-19m
  return Math.max(5, Math.min(19, Math.round(scaled)));
}

interface KiteRec {
  size: number;
  windRange: string;
  minKts: number;
  maxKts: number;
  pct: number;
  isPrimary: boolean;
}

function buildQuiver(
  hourly: HourlyWind[],
  weightKg: number,
  sport: "kite" | "wing"
): KiteRec[] {
  const daytime = hourly.filter((h) => {
    const hour = parseInt(h.time.split("T")[1].split(":")[0], 10);
    return hour >= 8 && hour <= 18;
  });

  const minRideable = sport === "wing" ? 12 : 12;
  const rideable = daytime.filter((h) => h.windSpeedKts >= minRideable);
  if (rideable.length === 0) return [];

  // Calculate kite size for each rideable hour
  const sizeMap = new Map<number, number>();
  for (const h of rideable) {
    const size = recommendKiteSizeForWeight(h.windSpeedKts, weightKg, sport);
    sizeMap.set(size, (sizeMap.get(size) || 0) + 1);
  }

  // Sort by size descending (biggest kite = lightest wind first)
  const sorted = [...sizeMap.entries()].sort((a, b) => b[0] - a[0]);

  const recs: KiteRec[] = [];
  for (const [size, count] of sorted) {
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

  // Mark the one with the highest % as primary
  if (recs.length > 0) {
    const maxIdx = recs.reduce((best, r, i) => (r.pct > recs[best].pct ? i : best), 0);
    recs[maxIdx].isPrimary = true;
  }

  return recs.slice(0, 4);
}

const WEIGHT_PRESETS = [60, 70, 80, 90, 100];

export function QuiverRecommendation({ hourly }: QuiverRecommendationProps) {
  const { sportMode } = useSportMode();
  const [weightKg, setWeightKg] = useState(75);

  const recs = useMemo(
    () => buildQuiver(hourly, weightKg, sportMode),
    [hourly, weightKg, sportMode]
  );

  const hasData = recs.length > 0;
  const unit = sportMode === "wing" ? "m" : "m";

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

      {/* Weight slider */}
      <div className="mb-6">
        <div className="flex items-center justify-between mb-2">
          <label className="text-[10px] uppercase font-bold text-tertiary tracking-wider">
            Rider Weight
          </label>
          <span className="text-sm font-mono font-bold text-primary">
            {weightKg} kg
          </span>
        </div>

        {/* Range slider */}
        <input
          type="range"
          min={40}
          max={120}
          step={1}
          value={weightKg}
          onChange={(e) => setWeightKg(Number(e.target.value))}
          className="w-full h-2 rounded-full appearance-none cursor-pointer bg-surface-container-highest accent-primary [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:w-5 [&::-webkit-slider-thumb]:h-5 [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:bg-primary [&::-webkit-slider-thumb]:shadow-lg [&::-webkit-slider-thumb]:shadow-primary/30 [&::-webkit-slider-thumb]:border-2 [&::-webkit-slider-thumb]:border-on-primary"
        />

        {/* Preset buttons */}
        <div className="flex justify-between mt-2">
          {WEIGHT_PRESETS.map((w) => (
            <button
              key={w}
              onClick={() => setWeightKg(w)}
              className={`px-2 py-1 rounded text-[10px] font-bold transition-colors ${
                weightKg === w
                  ? "text-primary"
                  : "text-on-surface-variant/50 hover:text-on-surface-variant"
              }`}
            >
              {w}
            </button>
          ))}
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
