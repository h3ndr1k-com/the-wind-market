"use client";

import Link from "next/link";
import { GearItem, GearType, HourlyWind } from "@/types";
import { useSportMode, SportMode } from "@/components/providers/sport-mode-provider";
import { useProfile } from "@/hooks/useProfile";
import { useMemo } from "react";
import { bracketForKiteSizeM, bracketForWind, distributeByBracket } from "@/lib/wind-color";
import { KiteIcon, WingIcon, WindsurfIcon } from "@/components/ui/icons";
import { recommend, type Skill } from "@/lib/sizing-tables";
import { isDaylightHour, summarizeRidingTime } from "@/lib/scoring";
import { resolveRiderThreshold } from "@/lib/rider-threshold";
import { climatologyRideablePct } from "@/lib/climatology-pct";

function GearIconForSport({ sport, className }: { sport: SportMode; className?: string }) {
  if (sport === "wing") return <WingIcon className={className} />;
  if (sport === "windsurf") return <WindsurfIcon className={className} />;
  return <KiteIcon className={className} />;
}

interface QuiverRecommendationProps {
  hourly: HourlyWind[];
  spotId?: string;
  historicalHoursPerDay?: number;
  // Subset of `hourly` filtered to the user's chosen booking window
  // (depart..return). Drives the Wind Distribution bar so the % per
  // bracket matches the dates the user is actually planning. Falls
  // back to `hourly` upstream when no period is chosen.
  periodHourly?: HourlyWind[];
  // Human-readable label for the period (e.g. "May 5 – May 12",
  // "Next 14 Days"). Rendered in the section heading.
  periodLabel?: string;
  // Noun used in the riding-time footer ("forecast" by default). When the
  // input is a synthesized climatology day (trip beyond the live window),
  // callers pass "typical" so the footer doesn't claim it's a forecast.
  hoursNoun?: string;
}

// Reference sizing tables for a 70 kg intermediate freeride rider.
// Interpolated from manufacturer-anchored sizing-tables.ts data (65kg and 75kg buckets).
// Linearly scales by weight/70 to produce per-rider optimal sizes for arbitrary weight.
// Formula: for each [wind, size], the 70kg size = 65kg_size + 0.5*(75kg_size - 65kg_size)
//
// Kite sizing (high end of bracket for freeride/twin-tip):
//   65kg: 12:[11,13] 16:[8,10] 20:[7,8] 25:[5,7] 30:[4,6]
//   75kg: 12:[12,14] 16:[9,11] 20:[8,9] 25:[6,8] 30:[5,7]
//   70kg (interpolated): 12:13.5 16:9.5 20:8.5 25:6.5 30:5.5
//
// Wing sizing (single per-band size from mfr charts):
//   65kg: 12:5.0 16:4.5 20:4.0 25:3.5 30:3.0
//   75kg: 12:5.5 16:5.0 20:4.5 25:4.0 30:3.5
//   70kg (interpolated): 12:5.25 16:4.75 20:4.25 25:3.75 30:3.25
//
// Windsurf sail sizing (freeride planing):
//   65kg: 12:6.5 16:5.8 20:5.2 25:4.5 30:4.0
//   75kg: 12:7.5 16:6.5 20:5.8 25:5.0 30:4.5
//   70kg (interpolated): 12:7.0 16:6.15 20:5.5 25:4.75 30:4.25

const KITE_TABLE_70KG: [number, number][] = [
  [12, 13.5],
  [16, 9.5],
  [20, 8.5],
  [25, 6.5],
  [30, 5.5],
];

const WING_TABLE_70KG: [number, number][] = [
  [12, 5.25],
  [16, 4.75],
  [20, 4.25],
  [25, 3.75],
  [30, 3.25],
];

const WINDSURF_TABLE_70KG: [number, number][] = [
  [12, 7.0],
  [16, 6.15],
  [20, 5.5],
  [25, 4.75],
  [30, 4.25],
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

// Map a sport mode to the gear type that carries the user's size-bearing
// equipment for that sport. Kites store size on `kite`, wings on `wing`,
// windsurfers on `windsurf_sail` — board sizes don't drive the quiver.
function gearTypeForSport(sport: SportMode): GearType {
  if (sport === "wing") return "wing";
  if (sport === "windsurf") return "windsurf_sail";
  return "kite";
}

// Filter the user's gear to size-bearing items for the chosen sport,
// parse the size string to meters, and sort big → small.
function userKites(gear: GearItem[], sport: SportMode): KiteWithSize[] {
  const wanted = gearTypeForSport(sport);
  return gear
    .filter((g) => g.type === wanted)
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

// Bin each daytime hour to the user's kite whose *bracket* contains the
// hour's wind, so per-kite % matches the Wind Distribution bar's per-bracket
// %. The previous "argmin |kite.size − optimal|" rule could pull a 12m kite's
// hours into the 10–15 bracket even though bracketForKiteSizeM(12) = 15–20,
// causing the visible mismatch between the two charts.
//
// When multiple user kites share a bracket (e.g. a 9m and a 10m both in
// 20–30), the closest-to-optimal kite for the hour breaks the tie. When no
// user kite covers a bracket, those hours stay unassigned — the gap shows
// up as kite-pcts summing to < 100, which is honest about the quiver hole.
function buildKiteCoverage(
  hourly: HourlyWind[],
  weightKg: number,
  sport: SportMode,
  kites: KiteWithSize[],
): { coverage: KiteCoverage[]; daytimeHours: number; rideableHours: number } {
  const daytime = hourly.filter(isDaylightHour);

  const stats = new Map<string, { hours: number; minKts: number; maxKts: number }>();
  for (const k of kites) {
    stats.set(k.id, { hours: 0, minKts: Infinity, maxKts: -Infinity });
  }

  // Pre-compute each kite's bracket label once.
  const kiteBracketLabel = new Map<string, string>(
    kites.map((k) => [k.id, bracketForKiteSizeM(k.sizeM, sport).label]),
  );

  let rideableHours = 0;
  for (const h of daytime) {
    const w = h.windSpeedKts;
    if (w >= RIDEABLE_FLOOR_KTS && w <= RIDEABLE_CEILING_KTS) rideableHours++;

    const hourBracket = bracketForWind(w);
    const matching = kites.filter(
      (k) => kiteBracketLabel.get(k.id) === hourBracket.label,
    );
    if (matching.length === 0) continue;

    // Tiebreak among kites in the same bracket: closest to the optimal
    // size for this exact wind speed wins the hour.
    const optimal = sizeForWind(w, weightKg, sport);
    let best = matching[0];
    let bestDist = Math.abs(best.sizeM - optimal);
    for (const k of matching) {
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

// Standard gear sizes (m) to probe when the user's quiver has < 20% coverage.
// Filtered against owned sizes before evaluation so we never re-suggest what
// they already have.
const STANDARD_SIZES_BY_SPORT: Record<SportMode, number[]> = {
  kite: [5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 16, 18, 21],
  wing: [2, 2.5, 3, 3.5, 4, 4.5, 5, 5.5, 6, 7],
  windsurf: [3.5, 4.2, 5.0, 5.8, 6.5, 7.5, 8.5, 10.0],
};

function gearWordForSport(sport: SportMode): string {
  if (sport === "wing") return "wing";
  if (sport === "windsurf") return "sail";
  return "kite";
}

// Try every standard size the user doesn't own and return the one that gives
// the highest riding-time %. Returns null when no candidate beats 10%
// (no meaningful coverage → no misleading suggestion).
function bestAlternativeGear(
  hourly: HourlyWind[],
  weightKg: number,
  sport: SportMode,
  ownedSizes: number[],
): { sizeM: number; pct: number } | null {
  const type = gearTypeForSport(sport);
  const candidates = STANDARD_SIZES_BY_SPORT[sport].filter(
    (s) => !ownedSizes.some((owned) => Math.abs(owned - s) < 0.75),
  );

  let best: { sizeM: number; pct: number } | null = null;
  for (const s of candidates) {
    const fakeGear = { id: `suggest-${s}`, type, size: `${s}m`, sizeM: s } as KiteWithSize;
    const { coverage } = buildKiteCoverage(hourly, weightKg, sport, [fakeGear]);
    const pct = coverage[0]?.pct ?? 0;
    if (!best || pct > best.pct) best = { sizeM: s, pct };
  }
  return best && best.pct >= 10 ? best : null;
}

// Fallback weight when the user hasn't set one on their profile. Picks the
// median rider weight — close enough that the per-kite math is meaningful
// without forcing a CTA on the spot detail page (weight lives on /profile).
const DEFAULT_WEIGHT_KG = 75;

export function QuiverRecommendation({
  hourly,
  spotId,
  historicalHoursPerDay,
  periodHourly,
  periodLabel,
  hoursNoun = "forecast",
}: QuiverRecommendationProps) {
  const { sportMode } = useSportMode();
  const { profile, mounted, user } = useProfile();
  const weightKg = profile.weightKg ?? DEFAULT_WEIGHT_KG;
  const usingDefaultWeight = profile.weightKg == null;
  const skill: Skill =
    profile.skillLevel === "beginner" || profile.skillLevel === "advanced"
      ? profile.skillLevel
      : "intermediate";
  const gear = profile.gear;
  // Both the Wind Distribution bar and the per-kite Riding Time use the
  // chosen period (depart..return) when set. Same input → bracket % and
  // kite % stay aligned: 32% in 10–15 kts means the kite mapped to that
  // bracket also reads 32%.
  const distributionHourly = periodHourly ?? hourly;
  const distributionLabel = periodLabel ?? "Next 14 Days";
  const threshold = resolveRiderThreshold(sportMode, user ? profile : null);
  const ridingTime = summarizeRidingTime(distributionHourly, threshold.lightWindMinKts, spotId);
  const isHistorical = historicalHoursPerDay != null;
  const overallRidingPct = isHistorical
    ? climatologyRideablePct(historicalHoursPerDay)
    : ridingTime.rideableHoursPct;
  const ridingDayLabel = isHistorical ? "10-hour kiting day" : "8-hour riding day";

  const kites = useMemo(() => userKites(gear, sportMode), [gear, sportMode]);

  const result = useMemo(() => {
    if (kites.length === 0) return null;
    return buildKiteCoverage(distributionHourly, weightKg, sportMode, kites);
  }, [distributionHourly, weightKg, sportMode, kites]);

  // Order rows by kite size ascending — small/strong-wind kite at top,
  // big/light-wind kite at bottom. Matches the bar-chart mock; the longest
  // bar self-identifies as the main kite.
  const ordered = useMemo(() => {
    if (!result) return [];
    return [...result.coverage].sort((a, b) => a.kite.sizeM - b.kite.sizeM);
  }, [result]);

  // When the user's quiver covers < 20% of daytime hours, find the standard
  // size that would give them the best coverage. Only shown after profile
  // hydrates (kite list is profile-dependent).
  const suggestion = useMemo(() => {
    if (!mounted || !result || result.daytimeHours === 0) return null;
    const totalPct = ordered.reduce((sum, c) => sum + c.pct, 0);
    if (totalPct >= 20) return null;
    return bestAlternativeGear(
      distributionHourly,
      weightKg,
      sportMode,
      kites.map((k) => k.sizeM),
    );
  }, [mounted, result, ordered, distributionHourly, weightKg, sportMode, kites]);

  // Wind-bracket distribution across all daytime hours (rideable + not)
  // for the chosen period. Drives the stacked summary bar at the top of
  // the section.
  const distribution = useMemo(() => {
    const daytime = distributionHourly.filter(isDaylightHour);
    return distributeByBracket(daytime.map((h) => h.windSpeedKts));
  }, [distributionHourly]);

  return (
    <div className="w-full">
      {/* Wind Distribution — renders IMMEDIATELY. Doesn't depend on the user
          profile (just the spot's hourly forecast), so there's no reason to
          gate it behind useProfile().mounted. Previously the whole component
          waited up to ~3s for Supabase auth/profile-hydration to resolve,
          even though this chart had nothing to wait for — that delay is what
          made spot-detail's wind charts feel like they "load slowly". */}
      <div className="rounded-xl border-2 border-white/20 p-4 mb-4">
        <h3 className="font-headline text-sm font-bold uppercase tracking-[0.2em] text-on-surface mb-3 flex items-center justify-between gap-2">
          <span>Wind Distribution · {distributionLabel}</span>
          <span className="text-xs text-on-surface/85 normal-case tracking-normal font-semibold">
            speed in kts
          </span>
        </h3>
        <TotalRidingTimeBar distribution={distribution.distribution} />
      </div>

      {/* Riding Time — gated on `mounted` because it reads the user's quiver
          (kite sizes) and weight from useProfile. Skeleton sits ONLY inside
          this card now; the distribution above is already painted while the
          profile hydrates. */}
      <div className="rounded-xl border-2 border-white/20 p-4">
        <h3 className="font-headline text-sm font-bold uppercase tracking-[0.2em] text-on-surface mb-4">
          Riding Time · {isHistorical ? "10-hour day" : "8-hour day"}
        </h3>

        {mounted && (
          <p className="text-sm text-on-surface mb-4">
            <strong>{overallRidingPct}%</strong> of a {ridingDayLabel}
            {hoursNoun === "typical" ? " · historical estimate" : ridingTime.estimatedDaylight ? " · estimated daylight" : " · daylight only"}
          </p>
        )}
        <p className="text-xs text-on-surface-variant mb-3">Gear coverage · share of daylight forecast by wind bracket</p>
        {!mounted ? (
          <div className="space-y-3">
            <div className="h-10 bg-surface-container/40 animate-pulse rounded" />
            <div className="h-10 bg-surface-container/40 animate-pulse rounded" />
          </div>
        ) : kites.length === 0 ? (
          <NoKitesFallback hourly={distributionHourly} weightKg={weightKg} sport={sportMode} skill={skill} />
        ) : !result || result.daytimeHours === 0 ? (
          <p className="text-sm text-on-surface-variant">
            Not enough wind in the forecast for riding.
          </p>
        ) : (
          <>
            <div className="space-y-3">
              {ordered.map((c) => (
                <KiteCoverageRow key={c.kite.id} coverage={c} sport={sportMode} />
              ))}
            </div>
            {suggestion && (
              <p className="mt-4 pt-4 border-t border-white/10 text-sm text-on-surface-variant">
                A{" "}
                <span className="font-bold text-on-surface">
                  {sportMode === "kite"
                    ? Math.round(suggestion.sizeM)
                    : suggestion.sizeM.toFixed(1)}m {gearWordForSport(sportMode)}
                </span>{" "}
                would cover{" "}
                <span className="font-bold text-on-surface">{suggestion.pct}%</span> of daylight wind brackets
              </p>
            )}
          </>
        )}

        {mounted && (
          <p className="text-sm text-on-surface mt-5 font-medium">
            Based on {weightKg}kg rider
            {usingDefaultWeight ? " (default)" : ""}
            {result ? ` · ${result.daytimeHours} ${hoursNoun} daylight hours sampled` : ""}
          </p>
        )}
      </div>
    </div>
  );
}

// Proportional stacked bar — each bracket's segment width = its share of the
// period's daytime hours. A spot that blows 10–15 kts 60% of the time shows a
// green segment filling 60% of the bar, with the remaining 40% split across
// the other colors. This answers "what wind will actually blow" at a glance;
// the per-kite Riding Time bars below answer the separate "which of my kites
// covers it" question. The % is printed inside segments wide enough to hold
// it; the legend underneath anchors every color→kts range regardless of width.
const INLINE_LABEL_MIN_PCT = 9; // below this a segment is too thin for text

function TotalRidingTimeBar({
  distribution,
}: {
  distribution: { bracket: { label: string; short: string; hex: string; fg: string }; pct: number }[];
}) {
  const segments = distribution.filter((d) => d.pct > 0);
  if (segments.length === 0) {
    return (
      <p className="text-sm text-on-surface-variant text-center py-4">
        No forecast data.
      </p>
    );
  }

  return (
    <div>
      <div className="flex w-full h-9 rounded-md overflow-hidden">
        {segments.map((d) => (
          <div
            key={d.bracket.short}
            className="flex items-center justify-center min-w-0"
            style={{ width: `${d.pct}%`, backgroundColor: d.bracket.hex, color: d.bracket.fg }}
            title={`${d.bracket.label}: ${Math.round(d.pct)}%`}
          >
            {d.pct >= INLINE_LABEL_MIN_PCT && (
              <span className="text-xs font-bold tabular-nums px-1 truncate">
                {Math.round(d.pct)}%
              </span>
            )}
          </div>
        ))}
      </div>

      {/* Color key — all brackets, so the kts→color mapping stays readable
          even when a segment is too thin to carry its own label. */}
      <div className="flex flex-wrap gap-x-4 gap-y-1.5 mt-3">
        {distribution.map((d) => (
          <div key={d.bracket.short} className="flex items-center gap-1.5">
            <span
              className="w-3 h-3 rounded-[2px] shrink-0"
              style={{ backgroundColor: d.bracket.hex }}
            />
            <span className="text-xs font-semibold text-on-surface whitespace-nowrap">
              {d.bracket.short}
            </span>
            <span
              className={`text-xs font-bold tabular-nums ${
                d.pct > 0 ? "text-on-surface/80" : "text-on-surface-variant/30"
              }`}
            >
              {Math.round(d.pct)}%
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

function KiteCoverageRow({
  coverage,
  sport,
}: {
  coverage: KiteCoverage;
  sport: SportMode;
}) {
  const { kite, pct } = coverage;
  // Color the kite by its OWN identity — the bracket of the wind range
  // this kite size is designed for. Locked per-size via bracketForKiteSizeM
  // so a 10m kite reads orange here AND in the 14-day forecast badge,
  // never shifting with the hour's actual wind. Kept in sync with
  // forecast-table.tsx via wind-color.ts.
  const bracket = bracketForKiteSizeM(kite.sizeM, sport);
  const barWidth = `${Math.max(pct, 2)}%`;

  return (
    <div className="flex items-center gap-4">
      <div className={`w-10 h-10 shrink-0 text-on-surface`}>
        <GearIconForSport sport={sport} className="w-full h-full" />
      </div>
      <div className="w-12 shrink-0 text-on-surface font-headline text-xl font-bold border-l border-outline-variant/30 pl-4">
        {kite.sizeM}m
      </div>
      <div className="flex-1 min-w-0 flex items-center gap-3">
        <div className="h-6" style={{ width: barWidth, backgroundColor: bracket.hex }} />
        <span className="text-sm font-bold text-on-surface tabular-nums shrink-0">
          {pct}%
        </span>
      </div>
    </div>
  );
}

// Fallback when the user has no gear of the current sport in profile.gear.
// Calls into the manufacturer-anchored sizing-tables to produce a realistic
// recommendation (no more 15m wings — the old linear weight scaling is gone).
function NoKitesFallback({
  hourly,
  weightKg,
  sport,
  skill,
}: {
  hourly: HourlyWind[];
  weightKg: number;
  sport: SportMode;
  skill: Skill;
}) {
  const daytime = hourly.filter(isDaylightHour);
  const rideable = daytime.filter(
    (h) => h.windSpeedKts >= RIDEABLE_FLOOR_KTS && h.windSpeedKts <= RIDEABLE_CEILING_KTS,
  );

  // Average rideable wind drives the recommendation. When the forecast has
  // zero rideable hours (cold spot, off-season), fall back to 15kt — the
  // modal "everybody plans" wind speed across all three sports.
  const avgKts =
    rideable.length > 0
      ? rideable.reduce((sum, h) => sum + h.windSpeedKts, 0) / rideable.length
      : 15;
  const { size, band } = recommend(sport, weightKg, avgKts, skill);

  // Kite sizes display as integers (12m, 14m); wing/windsurf carry the
  // half-size precision the manufacturer charts use (5.5m, 6.5m).
  const sizeLabel =
    sport === "kite" ? Math.round(size).toString() : size.toFixed(1);
  const gearWord = sport === "wing" ? "wing" : sport === "windsurf" ? "sail" : "kite";
  const ridingPct =
    daytime.length > 0 ? Math.round((rideable.length / daytime.length) * 100) : 0;

  return (
    <div className="space-y-3">
      <div className="flex items-center gap-4 p-4 rounded-xl bg-primary/10 border border-primary/30">
        <div className="w-14 shrink-0 text-center">
          <span className="text-2xl font-headline font-bold text-primary block leading-none">
            {sizeLabel}
          </span>
          <span className="text-[10px] uppercase font-bold text-on-surface-variant">
            m²
          </span>
        </div>
        <div className="flex-1 min-w-0">
          <div className="text-[10px] uppercase font-bold text-primary tracking-wider mb-1">
            Suggested {gearWord} · {band.label} wind
          </div>
          <div className="text-sm text-on-surface font-medium">
            <span className="font-bold">{ridingPct}%</span> wind-
            bracket coverage · {weightKg}kg {skill} rider
          </div>
        </div>
      </div>

      <div className="rounded-xl border-2 border-white/20 bg-surface-container/60 p-4">
        <p className="text-xs text-on-surface-variant mb-2">
          Add your {gearWord}s in your profile to see wind-bracket coverage for each one.
        </p>
        <Link
          href="/profile"
          className="text-xs font-bold uppercase tracking-widest text-primary hover:underline"
        >
          Add {gearWord}s →
        </Link>
      </div>
    </div>
  );
}
