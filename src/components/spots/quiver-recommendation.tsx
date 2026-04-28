"use client";

import Link from "next/link";
import { GearItem, HourlyWind } from "@/types";
import { useSportMode, SportMode } from "@/components/providers/sport-mode-provider";
import { useProfile } from "@/hooks/useProfile";
import { useMemo } from "react";
import {
  bracketForWind,
  distributeByBracket,
  WIND_BRACKETS,
} from "@/lib/wind-color";

// Inline kite glyph so we can apply currentColor + size buckets without
// fighting the existing KiteIcon's intrinsic stroke width. Stylized C-curve
// matches the screenshot mock.
function QuiverKiteIcon({ className = "" }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 48 40"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden
    >
      <path
        d="M6 22 C8 8, 40 8, 42 22"
        fill="currentColor"
        fillOpacity="0.85"
        stroke="currentColor"
      />
      <line x1="14" y1="20" x2="20" y2="36" />
      <line x1="34" y1="20" x2="28" y2="36" />
      <line x1="20" y1="14" x2="20" y2="22" stroke="currentColor" strokeOpacity="0.4" />
      <line x1="28" y1="14" x2="28" y2="22" stroke="currentColor" strokeOpacity="0.4" />
    </svg>
  );
}

interface QuiverRecommendationProps {
  hourly: HourlyWind[];
}

// Reference sizing tables for a 70 kg rider. Linearly scales by weight/70 to
// produce per-rider optimal sizes for an arbitrary weight.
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

const TABLES: Record<SportMode, [number, number][]> = {
  kite: KITE_TABLE_70KG,
  wing: WING_TABLE_70KG,
  windsurf: WINDSURF_TABLE_70KG,
};

// Practical kite floor — below this, even a 17m kite is marginal.
const RIDEABLE_FLOOR_KTS = 12;
// Above this, even a 5m kite is overpowered (safety ceiling).
const RIDEABLE_CEILING_KTS = 40;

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

// Optimal kite size for a given wind speed and rider weight.
function sizeForWind(windKts: number, weightKg: number, sport: SportMode): number {
  return interpolateTable(TABLES[sport], windKts) * (weightKg / 70);
}

// Parse the free-form size string ("12m", "10", "9.5m²") into a number.
function parseGearSize(raw: string): number | null {
  const m = raw.match(/(\d+(?:\.\d+)?)/);
  if (!m) return null;
  const n = parseFloat(m[1]);
  return Number.isFinite(n) && n > 0 ? n : null;
}

interface KiteWithSize extends GearItem {
  sizeM: number;
}

// Filter the user's gear to kites with a parseable size, sorted big → small.
function userKites(gear: GearItem[]): KiteWithSize[] {
  return gear
    .filter((g) => g.type === "kite")
    .map((g) => {
      const sizeM = parseGearSize(g.size);
      return sizeM != null ? { ...g, sizeM } : null;
    })
    .filter((k): k is KiteWithSize => k != null)
    .sort((a, b) => b.sizeM - a.sizeM);
}

interface KiteCoverage {
  kite: KiteWithSize;
  hours: number;
  pct: number; // % of daytime hours this kite is the best fit for
  minKts: number; // lowest forecast wind this kite was binned to
  maxKts: number; // highest forecast wind this kite was binned to
}

// Bin each rideable daytime hour to the user's kite whose size is closest to
// the optimal-for-that-wind size. Each hour belongs to one and only one kite,
// so percentages sum to ≤ 100 (≤ because hours below RIDEABLE_FLOOR_KTS or
// above RIDEABLE_CEILING_KTS are skipped — no kite covers them).
function buildKiteCoverage(
  hourly: HourlyWind[],
  weightKg: number,
  sport: SportMode,
  kites: KiteWithSize[],
): { coverage: KiteCoverage[]; daytimeHours: number; rideableHours: number } {
  const daytime = hourly.filter((h) => {
    const hour = parseInt(h.time.split("T")[1].split(":")[0], 10);
    return hour >= 8 && hour <= 18;
  });

  const stats = new Map<string, { hours: number; minKts: number; maxKts: number }>();
  for (const k of kites) {
    stats.set(k.id, { hours: 0, minKts: Infinity, maxKts: -Infinity });
  }

  let rideableHours = 0;
  for (const h of daytime) {
    const w = h.windSpeedKts;
    if (w < RIDEABLE_FLOOR_KTS || w > RIDEABLE_CEILING_KTS) continue;
    rideableHours++;
    const optimal = sizeForWind(w, weightKg, sport);
    let best = kites[0];
    let bestDist = Math.abs(best.sizeM - optimal);
    for (const k of kites) {
      const d = Math.abs(k.sizeM - optimal);
      if (d < bestDist) {
        best = k;
        bestDist = d;
      }
    }
    const s = stats.get(best.id)!;
    s.hours++;
    s.minKts = Math.min(s.minKts, w);
    s.maxKts = Math.max(s.maxKts, w);
  }

  const coverage: KiteCoverage[] = kites.map((kite) => {
    const s = stats.get(kite.id)!;
    return {
      kite,
      hours: s.hours,
      pct: daytime.length > 0 ? Math.round((s.hours / daytime.length) * 100) : 0,
      minKts: s.minKts === Infinity ? 0 : Math.round(s.minKts),
      maxKts: s.maxKts === -Infinity ? 0 : Math.round(s.maxKts),
    };
  });

  return { coverage, daytimeHours: daytime.length, rideableHours };
}

// Fallback weight when the user hasn't set one on their profile. Picks the
// median rider weight — close enough that the per-kite math is meaningful
// without forcing a CTA on the spot detail page (weight lives on /profile).
const DEFAULT_WEIGHT_KG = 75;

export function QuiverRecommendation({ hourly }: QuiverRecommendationProps) {
  const { sportMode } = useSportMode();
  const { profile, mounted } = useProfile();
  const weightKg = profile.weightKg ?? DEFAULT_WEIGHT_KG;
  const usingDefaultWeight = profile.weightKg == null;
  const gear = profile.gear;

  const kites = useMemo(() => userKites(gear), [gear]);

  const result = useMemo(() => {
    if (kites.length === 0) return null;
    return buildKiteCoverage(hourly, weightKg, sportMode, kites);
  }, [hourly, weightKg, sportMode, kites]);

  // Order rows by kite size ascending — small/strong-wind kite at top,
  // big/light-wind kite at bottom. Matches the bar-chart mock; the longest
  // bar self-identifies as the main kite.
  const ordered = useMemo(() => {
    if (!result) return [];
    return [...result.coverage].sort((a, b) => a.kite.sizeM - b.kite.sizeM);
  }, [result]);

  // Wind-bracket distribution across all daytime hours (rideable + not).
  // Drives the stacked summary bar at the top of the section.
  const distribution = useMemo(() => {
    const daytime = hourly.filter((h) => {
      const hour = parseInt(h.time.split("T")[1].split(":")[0], 10);
      return hour >= 8 && hour <= 18;
    });
    return distributeByBracket(daytime.map((h) => h.windSpeedKts));
  }, [hourly]);

  return (
    <div className="w-full">
      <h3 className="font-headline text-xl font-bold uppercase tracking-[0.2em] text-on-surface mb-4 text-center">
        Riding Time
      </h3>

      {!mounted ? (
        <div className="space-y-3">
          <div className="h-8 bg-surface-container/50 animate-pulse" />
          <div className="h-10 bg-surface-container/40 animate-pulse" />
        </div>
      ) : (
        <>
          <TotalRidingTimeBar distribution={distribution.distribution} />

          {kites.length === 0 ? (
            <div className="mt-6">
              <NoKitesFallback hourly={hourly} weightKg={weightKg} sport={sportMode} />
            </div>
          ) : !result || result.daytimeHours === 0 ? (
            <p className="text-sm text-on-surface-variant mt-6">
              Not enough wind in the forecast for riding.
            </p>
          ) : (
            <div className="space-y-3 mt-6">
              {ordered.map((c) => (
                <KiteCoverageRow key={c.kite.id} coverage={c} />
              ))}
            </div>
          )}

          <p className="text-xs text-on-surface-variant/70 mt-5 uppercase tracking-wider text-center">
            Based on {weightKg}kg rider
            {usingDefaultWeight ? " (default)" : ""}
            {result ? ` · ${result.rideableHours} of ${result.daytimeHours} forecast hours rideable` : ""}
          </p>
        </>
      )}
    </div>
  );
}

// Stacked horizontal bar showing the wind-strength distribution of the
// daytime forecast. Square corners + 1px gaps so each bracket reads as a
// distinct chunk. Bracket label sits above its segment when the segment
// has enough width to fit text.
function TotalRidingTimeBar({
  distribution,
}: {
  distribution: { bracket: { label: string; short: string; bgClass: string }; pct: number }[];
}) {
  const visible = distribution.filter((d) => d.pct > 0);
  if (visible.length === 0) {
    return (
      <p className="text-sm text-on-surface-variant text-center py-4">
        No forecast data.
      </p>
    );
  }

  return (
    <div className="space-y-1">
      {/* Labels above each visible segment */}
      <div className="flex w-full text-[10px] font-bold uppercase tracking-wider text-on-surface-variant gap-[2px]">
        {visible.map((d) => (
          <div
            key={d.bracket.short}
            style={{ width: `${d.pct}%` }}
            className="text-center truncate min-w-0"
          >
            {d.pct >= 6 ? d.bracket.short : ""}
          </div>
        ))}
      </div>
      {/* Stacked bar — square corners, thin gaps between segments */}
      <div className="flex w-full h-7 gap-[2px]">
        {visible.map((d) => (
          <div
            key={d.bracket.short}
            style={{ width: `${d.pct}%` }}
            className={d.bracket.bgClass}
            title={`${d.bracket.label}: ${Math.round(d.pct)}%`}
          />
        ))}
      </div>
      {/* Percentages below — only when segment is wide enough to hold the number */}
      <div className="flex w-full text-[10px] font-bold tabular-nums text-on-surface-variant gap-[2px]">
        {visible.map((d) => (
          <div
            key={d.bracket.short}
            style={{ width: `${d.pct}%` }}
            className="text-center truncate min-w-0"
          >
            {d.pct >= 6 ? `${Math.round(d.pct)}%` : ""}
          </div>
        ))}
      </div>
    </div>
  );
}

function KiteCoverageRow({ coverage }: { coverage: KiteCoverage }) {
  const { kite, pct, minKts, maxKts } = coverage;
  // Color the kite by the wind bracket of its primary range — a 10m kite
  // covering 18–22 kts reads as orange, a 13m covering 12–15 kts reads cyan.
  const midKts = pct > 0 ? (minKts + maxKts) / 2 : 0;
  const bracket = bracketForWind(midKts);
  const barWidth = `${Math.max(pct, 2)}%`;

  return (
    <div className="flex items-center gap-4">
      <div className={`w-12 h-10 shrink-0 ${bracket.textClass}`}>
        <QuiverKiteIcon className="w-full h-full" />
      </div>
      <div className="w-12 shrink-0 text-on-surface font-headline text-xl font-bold border-l border-outline-variant/30 pl-4">
        {kite.sizeM}m
      </div>
      <div className="flex-1 min-w-0 flex items-center gap-3">
        <div className={`h-6 ${bracket.bgClass}`} style={{ width: barWidth }} />
        <span className="text-sm font-bold text-on-surface tabular-nums shrink-0">
          {pct}%
        </span>
      </div>
    </div>
  );
}

// Fallback when the user has no kites in profile.gear yet.
// Shows a generic best-fit recommendation (10m anchor based on their weight)
// plus a CTA to add their kites for a real quiver match.
function NoKitesFallback({
  hourly,
  weightKg,
  sport,
}: {
  hourly: HourlyWind[];
  weightKg: number;
  sport: SportMode;
}) {
  const daytime = hourly.filter((h) => {
    const hour = parseInt(h.time.split("T")[1].split(":")[0], 10);
    return hour >= 8 && hour <= 18;
  });

  // Average wind across the rideable daytime hours → one "best kite" anchor.
  // Falls back to a 10m-equivalent default if no rideable hours are in scope,
  // per Hendrik's "default to 10m" rule.
  const rideable = daytime.filter(
    (h) => h.windSpeedKts >= RIDEABLE_FLOOR_KTS && h.windSpeedKts <= RIDEABLE_CEILING_KTS,
  );
  const avgKts =
    rideable.length > 0
      ? rideable.reduce((sum, h) => sum + h.windSpeedKts, 0) / rideable.length
      : 0;
  const recommendedSize =
    avgKts > 0 ? Math.round(sizeForWind(avgKts, weightKg, sport)) : 10;
  const ridingPct =
    daytime.length > 0 ? Math.round((rideable.length / daytime.length) * 100) : 0;

  return (
    <div className="space-y-3">
      <div className="flex items-center gap-4 p-4 rounded-xl bg-primary/10 border border-primary/30">
        <div className="w-14 shrink-0 text-center">
          <span className="text-2xl font-headline font-bold text-primary block leading-none">
            {recommendedSize}
          </span>
          <span className="text-[10px] uppercase font-bold text-on-surface-variant">
            m²
          </span>
        </div>
        <div className="flex-1 min-w-0">
          <div className="text-[10px] uppercase font-bold text-primary tracking-wider mb-1">
            {sport === "wing" ? "Suggested wing" : sport === "windsurf" ? "Suggested sail" : "Suggested kite"}
          </div>
          <div className="text-xs text-on-surface-variant">
            <span className="font-bold text-on-surface">{ridingPct}%</span> riding
            time · based on {weightKg}kg rider
          </div>
        </div>
      </div>

      <div className="rounded-xl border border-outline-variant/30 bg-surface-container/60 p-4">
        <p className="text-xs text-on-surface-variant mb-2">
          Add your kites in your profile to see riding time for each one.
        </p>
        <Link
          href="/profile"
          className="text-xs font-bold uppercase tracking-widest text-primary hover:underline"
        >
          Add kites →
        </Link>
      </div>
    </div>
  );
}
