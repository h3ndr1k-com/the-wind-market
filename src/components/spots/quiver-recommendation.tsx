"use client";

import { HourlyWind } from "@/types";
import { useSportMode, SportMode } from "@/components/providers/sport-mode-provider";
import { useMemo, useState } from "react";
import { KiteIcon, WingIcon, WindsurfIcon } from "@/components/ui/icons";

interface QuiverRecommendationProps {
  hourly: HourlyWind[];
}

// Standard sizes available on the market per sport.
const STANDARD_KITE_SIZES = [5, 6, 7, 8, 9, 10, 12, 14, 17];
const STANDARD_WING_SIZES = [3, 3.5, 4, 4.5, 5, 5.5, 6, 7];
// Freeride windsurf sail sizes — skips speed-sail specialty sizes <3.7.
const STANDARD_WINDSURF_SIZES = [3.7, 4.2, 4.7, 5.0, 5.3, 5.8, 6.5, 7.0, 7.5, 8.5];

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

// Windsurf freeride sail sizing — rough rule "weight in kg / 10 = sail m² at 15kt"
// adjusted down as wind climbs. Numbers calibrated to common sizing charts
// (Severne / Loft / Duotone freeride).
const WINDSURF_TABLE_70KG: [number, number][] = [
  [10, 8.5],
  [13, 7.5],
  [16, 6.5],
  [20, 5.8],
  [24, 5.3],
  [28, 4.7],
  [32, 4.2],
  [36, 3.7],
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

const TABLES: Record<SportMode, [number, number][]> = {
  kite: KITE_TABLE_70KG,
  wing: WING_TABLE_70KG,
  windsurf: WINDSURF_TABLE_70KG,
};

const SIZE_SCALES: Record<SportMode, number[]> = {
  kite: STANDARD_KITE_SIZES,
  wing: STANDARD_WING_SIZES,
  windsurf: STANDARD_WINDSURF_SIZES,
};

function sizeForWind(windKts: number, weightKg: number, sport: SportMode): number {
  return interpolateTable(TABLES[sport], windKts) * (weightKg / 70);
}

function snapToStandard(exactSize: number, sport: SportMode): number {
  const sizes = SIZE_SCALES[sport];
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
  pct: number; // % of daytime forecast hours that fall in this bracket
}

// Fixed wind brackets — each always produces a distinct kite size at any rider weight.
// `refWindKts` is the wind speed used to compute the bracket's kite size. Using the LOW
// end of each bracket sizes you up for the lightest wind you'll see in that band,
// which is generally how riders pick a kite (you'd rather be slightly overpowered
// than under).
// TODO(hendrik): confirm these brackets feel right. Defaults below produce
//   14m / 10m / 8m at 70kg, 15m / 11m / 9m at 80kg.
const WIND_BRACKETS = [
  { label: "Light wind",  minKts: 12, maxKts: 18, refWindKts: 12 },
  { label: "Medium wind", minKts: 18, maxKts: 24, refWindKts: 18 },
  { label: "Strong wind", minKts: 24, maxKts: 99, refWindKts: 24 },
];

function buildQuiver(
  hourly: HourlyWind[],
  weightKg: number,
  sport: SportMode
): QuiverRec[] {
  // Filter to daytime hours only
  const daytime = hourly.filter((h) => {
    const hour = parseInt(h.time.split("T")[1].split(":")[0], 10);
    return hour >= 8 && hour <= 18;
  });

  if (daytime.length === 0) return [];

  return WIND_BRACKETS.map((bracket) => {
    const hoursInBracket = daytime.filter(
      (h) => h.windSpeedKts >= bracket.minKts && h.windSpeedKts < bracket.maxKts
    );
    const exactSize = sizeForWind(bracket.refWindKts, weightKg, sport);
    const size = snapToStandard(exactSize, sport);
    const rangeLabel =
      bracket.maxKts >= 99
        ? `${bracket.minKts}+ kts`
        : `${bracket.minKts}–${bracket.maxKts} kts`;
    return {
      size,
      label: bracket.label,
      windRange: rangeLabel,
      pct: Math.round((hoursInBracket.length / daytime.length) * 100),
    };
  });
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
  // Highlight the bracket with the most forecast hours (the kite you'll use most).
  const primaryIdx = recs.reduce(
    (best, rec, i, arr) => (rec.pct > arr[best].pct ? i : best),
    0
  );
  const SportIcon = sportMode === "wing" ? WingIcon : sportMode === "windsurf" ? WindsurfIcon : KiteIcon;

  return (
    <div className="w-full">
      {/* Header — single kite icon */}
      <div className="flex items-center gap-3 mb-5">
        <SportIcon className="w-8 h-8 text-primary" />
        <h3 className="font-headline text-2xl font-bold uppercase tracking-tight">
          Your Quiver
        </h3>
      </div>

      {/* Weight stepper */}
      <div className="mb-6">
        <label className="text-[10px] uppercase font-bold text-tertiary tracking-wider block mb-2">
          Rider Weight
        </label>

        <div className="flex items-center gap-3">
          <button
            type="button"
            aria-label="Decrease weight"
            onClick={() => setWeightKg((w) => Math.max(40, w - 1))}
            className="w-10 h-10 rounded-full bg-surface-container-highest text-on-surface font-bold text-xl flex items-center justify-center hover:bg-primary/10 active:scale-95 transition"
          >
            −
          </button>
          <div className="flex-1 text-center">
            <span className="text-3xl font-headline font-bold text-primary tabular-nums">
              {weightKg}
            </span>
            <span className="text-sm text-on-surface-variant ml-1">kg</span>
          </div>
          <button
            type="button"
            aria-label="Increase weight"
            onClick={() => setWeightKg((w) => Math.min(120, w + 1))}
            className="w-10 h-10 rounded-full bg-surface-container-highest text-on-surface font-bold text-xl flex items-center justify-center hover:bg-primary/10 active:scale-95 transition"
          >
            +
          </button>
        </div>

        <div className="flex justify-between mt-3 gap-1">
          {WEIGHT_PRESETS.map((w) => (
            <button
              key={w}
              type="button"
              onClick={() => setWeightKg(w)}
              className={`flex-1 px-2 py-1.5 rounded-md text-[11px] font-bold transition-colors ${
                weightKg === w
                  ? "bg-primary/15 text-primary"
                  : "text-on-surface-variant/60 hover:text-on-surface-variant hover:bg-surface-container"
              }`}
            >
              {w}
            </button>
          ))}
        </div>
      </div>

      {/* Recommendation — one main kite + also-bring suggestions */}
      {!hasData ? (
        <p className="text-sm text-on-surface-variant">
          Not enough wind in the forecast for riding.
        </p>
      ) : (() => {
        const mainRec = recs[primaryIdx];
        const alsoBring = recs
          .map((r, i) => ({ r, i }))
          .filter(({ r, i }) => i !== primaryIdx && r.pct >= 10);

        return (
          <div>
            {/* Main kite — hero block */}
            <div className="flex items-center gap-4 p-5 rounded-xl bg-primary/10 border border-primary/30">
              <div className="w-16 shrink-0 text-center">
                <span className="text-3xl font-headline font-bold text-primary block leading-none">
                  {mainRec.size}
                </span>
                <span className="text-[10px] uppercase font-bold text-on-surface-variant">
                  m²
                </span>
              </div>
              <div className="flex-1 min-w-0">
                <div className="text-[10px] uppercase font-bold text-primary tracking-wider mb-1">
                  {sportMode === "wing" ? "Main wing" : sportMode === "windsurf" ? "Main sail" : "Main kite"}
                </div>
                <div className="text-sm text-on-surface leading-snug">
                  Covers <span className="font-bold">{mainRec.pct}%</span> of
                  your riding · {mainRec.windRange}
                </div>
              </div>
            </div>

            {/* Also-bring suggestions */}
            {alsoBring.length > 0 && (
              <div className="mt-4">
                <div className="text-[10px] uppercase font-bold text-tertiary tracking-wider mb-2">
                  Also bring
                </div>
                <div className="space-y-2">
                  {alsoBring.map(({ r }) => {
                    const reason =
                      r.size > mainRec.size
                        ? "for light days"
                        : "if it spikes";
                    return (
                      <div
                        key={r.size + r.label}
                        className="flex items-center gap-3 px-3 py-2 rounded-lg bg-surface-container border border-outline-variant/10"
                      >
                        <span className="font-headline font-bold text-on-surface w-10 text-center">
                          {r.size}
                          <span className="text-[9px] text-on-surface-variant ml-0.5">m²</span>
                        </span>
                        <span className="text-xs text-on-surface-variant flex-1">
                          {reason} · {r.windRange}
                        </span>
                        <span className="text-[11px] font-mono font-bold text-on-surface-variant">
                          {r.pct}%
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        );
      })()}

      <p className="text-xs text-on-surface-variant mt-4 uppercase tracking-wider">
        Based on {weightKg}kg rider · forecast daytime wind
      </p>
    </div>
  );
}
