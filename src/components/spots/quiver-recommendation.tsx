"use client";

import { HourlyWind } from "@/types";
import { useSportMode } from "@/components/providers/sport-mode-provider";
import { useMemo, useState } from "react";
import { KiteIcon, WingIcon } from "@/components/ui/icons";

interface QuiverRecommendationProps {
  hourly: HourlyWind[];
}

// Standard kite sizes available on the market
const STANDARD_KITE_SIZES = [5, 6, 7, 8, 9, 10, 12, 14, 17];
const STANDARD_WING_SIZES = [3, 3.5, 4, 4.5, 5, 5.5, 6, 7];

// Reference sizing for 70kg rider
const KITE_TABLE_70KG: [number, number][] = [
  [12, 15],
  [15, 12],
  [19, 10],
  [22, 9],
  [25, 8],
  [28, 7],
  [32, 6],
  [36, 5],
];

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

function sizeForWind(windKts: number, weightKg: number, sport: "kite" | "wing"): number {
  const table = sport === "wing" ? WING_TABLE_70KG : KITE_TABLE_70KG;
  return interpolateTable(table, windKts) * (weightKg / 70);
}

function snapToStandard(exactSize: number, sport: "kite" | "wing"): number {
  const sizes = sport === "wing" ? STANDARD_WING_SIZES : STANDARD_KITE_SIZES;
  let best = sizes[0];
  let bestDist = Math.abs(exactSize - best);
  for (const s of sizes) {
    const d = Math.abs(exactSize - s);
    if (d < bestDist) {
      best = s;
      bestDist = d;
    }
  }
  return best;
}

interface QuiverRec {
  size: number;
  label: string;
  windRange: string;
  pct: number; // % of rideable hours covered
}

function buildQuiver(
  hourly: HourlyWind[],
  weightKg: number,
  sport: "kite" | "wing"
): QuiverRec[] {
  // Filter to daytime hours only
  const daytime = hourly.filter((h) => {
    const hour = parseInt(h.time.split("T")[1].split(":")[0], 10);
    return hour >= 8 && hour <= 18;
  });

  const minRideable = 12;
  const rideable = daytime.filter((h) => h.windSpeedKts >= minRideable);
  if (rideable.length === 0) return [];

  const winds = rideable.map((h) => h.windSpeedKts);
  const minWind = Math.min(...winds);
  const maxWind = Math.max(...winds);

  // Calculate exact sizes for the wind extremes
  const sizeForLight = sizeForWind(minWind, weightKg, sport);
  const sizeForStrong = sizeForWind(maxWind, weightKg, sport);

  // Snap to standard sizes
  const bigKite = snapToStandard(sizeForLight, sport); // light wind = bigger kite
  const smallKite = snapToStandard(sizeForStrong, sport); // strong wind = smaller kite

  if (bigKite === smallKite) {
    // Narrow wind range — one kite does it all
    return [{
      size: bigKite,
      label: "All-round",
      windRange: `${Math.round(minWind)}–${Math.round(maxWind)} kts`,
      pct: 100,
    }];
  }

  // Check if there's a meaningful gap that needs a mid kite
  const sizes = sport === "wing" ? STANDARD_WING_SIZES : STANDARD_KITE_SIZES;

  const stepsApart = Math.abs(sizes.indexOf(bigKite) - sizes.indexOf(smallKite));

  if (stepsApart <= 1) {
    // Adjacent sizes — recommend both
    return buildTwoKiteRecs(rideable, daytime.length, weightKg, sport, bigKite, smallKite);
  }

  // Wide range — pick a mid kite
  const midExact = sizeForWind((minWind + maxWind) / 2, weightKg, sport);
  let midKite = snapToStandard(midExact, sport);

  // Make sure mid is actually between big and small
  if (midKite >= bigKite) midKite = sizes[sizes.indexOf(bigKite) - 1] ?? bigKite;
  if (midKite <= smallKite) midKite = sizes[sizes.indexOf(smallKite) + 1] ?? smallKite;

  // If mid collapsed to one of the extremes, just do two kites
  if (midKite === bigKite || midKite === smallKite || midKite < smallKite || midKite > bigKite) {
    return buildTwoKiteRecs(rideable, daytime.length, weightKg, sport, bigKite, smallKite);
  }

  // Three kites
  return buildThreeKiteRecs(rideable, daytime.length, weightKg, sport, bigKite, midKite, smallKite);
}

function buildTwoKiteRecs(
  rideable: HourlyWind[],
  totalDaytime: number,
  weightKg: number,
  sport: "kite" | "wing",
  bigKite: number,
  smallKite: number
): QuiverRec[] {
  const midpoint = (bigKite + smallKite) / 2;
  const bigHours = rideable.filter((h) => sizeForWind(h.windSpeedKts, weightKg, sport) >= midpoint);
  const smallHours = rideable.filter((h) => sizeForWind(h.windSpeedKts, weightKg, sport) < midpoint);

  const recs: QuiverRec[] = [];
  if (bigHours.length > 0) {
    const winds = bigHours.map((h) => h.windSpeedKts);
    recs.push({
      size: bigKite,
      label: "Light wind",
      windRange: `${Math.round(Math.min(...winds))}–${Math.round(Math.max(...winds))} kts`,
      pct: Math.round((bigHours.length / totalDaytime) * 100),
    });
  }
  if (smallHours.length > 0) {
    const winds = smallHours.map((h) => h.windSpeedKts);
    recs.push({
      size: smallKite,
      label: "Strong wind",
      windRange: `${Math.round(Math.min(...winds))}–${Math.round(Math.max(...winds))} kts`,
      pct: Math.round((smallHours.length / totalDaytime) * 100),
    });
  }
  return recs;
}

function buildThreeKiteRecs(
  rideable: HourlyWind[],
  totalDaytime: number,
  weightKg: number,
  sport: "kite" | "wing",
  bigKite: number,
  midKite: number,
  smallKite: number
): QuiverRec[] {
  const upperThreshold = (bigKite + midKite) / 2;
  const lowerThreshold = (midKite + smallKite) / 2;

  const bigHours = rideable.filter((h) => sizeForWind(h.windSpeedKts, weightKg, sport) >= upperThreshold);
  const midHours = rideable.filter((h) => {
    const s = sizeForWind(h.windSpeedKts, weightKg, sport);
    return s < upperThreshold && s >= lowerThreshold;
  });
  const smallHours = rideable.filter((h) => sizeForWind(h.windSpeedKts, weightKg, sport) < lowerThreshold);

  const recs: QuiverRec[] = [];
  const groups = [
    { hours: bigHours, size: bigKite, label: "Light wind" },
    { hours: midHours, size: midKite, label: "Medium wind" },
    { hours: smallHours, size: smallKite, label: "Strong wind" },
  ];

  for (const g of groups) {
    if (g.hours.length > 0) {
      const winds = g.hours.map((h) => h.windSpeedKts);
      recs.push({
        size: g.size,
        label: g.label,
        windRange: `${Math.round(Math.min(...winds))}–${Math.round(Math.max(...winds))} kts`,
        pct: Math.round((g.hours.length / totalDaytime) * 100),
      });
    }
  }
  return recs;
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
  const SportIcon = sportMode === "wing" ? WingIcon : KiteIcon;

  return (
    <div className="w-full">
      {/* Header — single kite icon */}
      <div className="flex items-center gap-3 mb-5">
        <SportIcon className="w-8 h-8 text-primary" />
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

        <input
          type="range"
          min={40}
          max={120}
          step={1}
          value={weightKg}
          onChange={(e) => setWeightKg(Number(e.target.value))}
          className="w-full h-2 rounded-full appearance-none cursor-pointer bg-surface-container-highest accent-primary [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:w-5 [&::-webkit-slider-thumb]:h-5 [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:bg-primary [&::-webkit-slider-thumb]:shadow-lg [&::-webkit-slider-thumb]:shadow-primary/30 [&::-webkit-slider-thumb]:border-2 [&::-webkit-slider-thumb]:border-on-primary"
        />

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

      {/* Recommendation */}
      {!hasData ? (
        <p className="text-sm text-on-surface-variant">
          Not enough wind in the forecast for riding.
        </p>
      ) : (
        <div className="space-y-3">
          {recs.map((rec, i) => (
            <div
              key={rec.size}
              className={`flex items-center gap-4 p-4 rounded-xl transition-colors ${
                i === 0
                  ? "bg-primary/10 border border-primary/30"
                  : "bg-surface-container border border-outline-variant/10"
              }`}
            >
              {/* Size */}
              <div className="w-14 shrink-0 text-center">
                <span
                  className={`text-2xl font-headline font-bold block ${
                    i === 0 ? "text-primary" : "text-on-surface"
                  }`}
                >
                  {rec.size}
                </span>
                <span className="text-[10px] uppercase font-bold text-on-surface-variant">
                  m²
                </span>
              </div>

              {/* Details */}
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2 mb-1.5">
                  <span className={`text-xs font-bold uppercase tracking-wider ${
                    i === 0 ? "text-primary" : "text-on-surface-variant"
                  }`}>
                    {rec.label}
                  </span>
                  <span className="text-xs font-mono text-on-surface-variant">
                    {rec.windRange}
                  </span>
                </div>
                {/* Usage bar */}
                <div className="flex items-center gap-2">
                  <div className="h-2 flex-1 bg-surface-container-highest rounded-full overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all duration-700 ease-out ${
                        i === 0 ? "bg-primary" : "bg-outline"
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
        Based on {weightKg}kg rider · forecast daytime wind
      </p>
    </div>
  );
}
