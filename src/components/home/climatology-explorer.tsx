"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import Image from "next/image";
import { KiteSpot, Region, WindSpeedUnit } from "@/types";
import { rankSpotsByClimatology, isClimatologyKiteable } from "@/lib/scoring";
import { regionForCountry } from "@/lib/regions";
import { getSpotImage } from "@/lib/spot-images";
import { countryToFlag } from "@/lib/country-flag";
import { formatWindSpeed } from "@/lib/units";
import { windChipStyle, windFillStyle } from "@/lib/wind-color";
import { useSportMode } from "@/components/providers/sport-mode-provider";
import { useProfile } from "@/hooks/useProfile";
import { ClimatologyMap } from "@/components/home/climatology-map";

interface ClimatologyExplorerProps {
  spots: KiteSpot[];
}

type ViewMode = "spots" | "countries" | "map";

const MONTHS = [
  "Jan", "Feb", "Mar", "Apr", "May", "Jun",
  "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
];

// 7 user-facing region pills. "Americas" rolls up four underlying regions
// because most users think continental, not Caribbean-vs-Central-America.
// Internally still uses the granular `Region` union from types/index.ts.
type RegionPill =
  | "All"
  | "Americas"
  | "Europe"
  | "Africa"
  | "Middle East"
  | "Asia"
  | "Oceania";

const REGION_PILLS: RegionPill[] = [
  "All", "Americas", "Europe", "Africa", "Middle East", "Asia", "Oceania",
];

const AMERICAS_REGIONS: Region[] = [
  "North America", "Caribbean", "Central America", "South America",
];

const TOP_SPOTS = 10;
const TOP_COUNTRIES = 12;
const MAP_SPOTS = 30; // denser on the map than the cards grid

function spotMatchesPill(spot: KiteSpot, pill: RegionPill): boolean {
  if (pill === "All") return true;
  const region = regionForCountry(spot.country);
  if (!region) return false;
  if (pill === "Americas") return AMERICAS_REGIONS.includes(region);
  return region === (pill as Region);
}

function formatBestMonths(months: number[]): string {
  if (!months.length) return "";
  const sorted = [...months].sort((a, b) => a - b);
  const ranges: [number, number][] = [];
  let start = sorted[0];
  let prev = sorted[0];
  for (let i = 1; i < sorted.length; i++) {
    if (sorted[i] === prev + 1) {
      prev = sorted[i];
    } else {
      ranges.push([start, prev]);
      start = sorted[i];
      prev = sorted[i];
    }
  }
  ranges.push([start, prev]);
  const short = (m: number) => MONTHS[m - 1];
  return ranges
    .map(([a, b]) => (a === b ? short(a) : `${short(a)}–${short(b)}`))
    .join(", ");
}

/**
 * 12-bar inline sparkline normalized to the array's own max so seasonality
 * is visible regardless of absolute level. Selected month highlights.
 */
function Sparkline({ values, highlightMonth }: { values: number[]; highlightMonth: number }) {
  const max = Math.max(1, ...values);
  return (
    <div className="flex items-end gap-[2px] h-6">
      {values.map((v, i) => {
        const h = Math.max(2, Math.round((v / max) * 24));
        const isActive = i + 1 === highlightMonth;
        return (
          <span
            key={i}
            aria-hidden
            className={`w-[3px] rounded-sm ${
              isActive ? "bg-primary" : "bg-on-surface-variant/40"
            }`}
            style={{ height: `${h}px` }}
          />
        );
      })}
    </div>
  );
}

// ──────────────────────────────────────────────────────────────────────────
// Spot card (for Spots view)
// ──────────────────────────────────────────────────────────────────────────

interface SpotCardProps {
  spot: KiteSpot;
  month: number;
  index: number;
  windUnit: WindSpeedUnit;
}

function SpotCard({ spot, month, index, windUnit }: SpotCardProps) {
  const meanKt = spot.meanWindKtsByMonth?.[month - 1];
  const hoursPerDay = spot.kiteableHoursByMonth?.[month - 1];
  const bestMonthsLabel = formatBestMonths(spot.bestMonths);
  const sparklineValues =
    spot.kiteableHoursByMonth ?? spot.meanWindKtsByMonth ?? [];

  // Carry the user-selected month (0-indexed) into the destination/spot URL
  // so the landing page can highlight the right month on the WindProfileChart
  // and surface "Best Windows in [Month]" — closes the loop between
  // homepage month selection and weekly windows.
  const spotHref = `/spots/${spot.id}?month=${month - 1}`;

  return (
    <Link
      href={spotHref}
      className="spotlight-hover glass-card rounded-2xl overflow-hidden group cursor-pointer hover:bg-surface-container-high/50 transition-all duration-300 flex flex-col"
    >
      <div className="relative h-36 w-full bg-surface-container-low">
        <Image
          src={getSpotImage(spot.id)}
          alt={`${spot.name}, ${spot.country}`}
          fill
          sizes="(max-width: 768px) 100vw, 320px"
          className="object-cover"
        />
        <div className="absolute inset-0 bg-gradient-to-t from-black/50 via-transparent to-black/10" />
        <div className="absolute top-3 left-3">
          <div className="px-2.5 py-1 rounded-full bg-surface-container/80 backdrop-blur-sm text-[10px] uppercase tracking-widest font-bold text-primary">
            #{index + 1}
          </div>
        </div>
        {meanKt != null && (
          <div className="absolute bottom-3 right-3">
            <div
              className="px-2.5 py-1 rounded-full backdrop-blur-sm text-xs font-bold shadow-sm"
              style={windFillStyle(meanKt)}
              title={`Average wind in ${MONTHS[month - 1]} (10-yr climatology)`}
            >
              {formatWindSpeed(meanKt, windUnit)}{" "}
              <span className="font-medium opacity-75">avg</span>
            </div>
          </div>
        )}
      </div>
      <div className="p-5 flex flex-col gap-3 flex-1">
        <div>
          <div className="text-xs uppercase tracking-widest text-on-surface-variant/60 font-bold">
            {spot.country}
          </div>
          <div className="text-base font-bold text-on-surface leading-tight mt-0.5">
            {spot.name}
          </div>
        </div>
        <div className="flex items-center gap-3 text-[11px] text-on-surface-variant">
          {bestMonthsLabel && (
            <span className="font-medium">Best: {bestMonthsLabel}</span>
          )}
          {hoursPerDay != null && (
            <>
              <span aria-hidden className="opacity-40">·</span>
              <span>{hoursPerDay.toFixed(1)}h/day kiteable</span>
            </>
          )}
        </div>
        <div className="mt-auto">
          <Sparkline values={sparklineValues} highlightMonth={month} />
        </div>
      </div>
    </Link>
  );
}

// ──────────────────────────────────────────────────────────────────────────
// Country aggregation
// ──────────────────────────────────────────────────────────────────────────

interface CountryEntry {
  country: string;
  meanWindKtsForMonth: number;
  spotCount: number;
  peakMonth: number;
  peakKt: number;
  topSpotNames: string[];
  monthlyMean: number[];
}

/**
 * Group spots by country, compute per-country aggregates for the selected
 * month + a year-round seasonality curve. Spots without climatology are
 * skipped silently — they shouldn't drag a country's mean down.
 */
function aggregateByCountry(spots: KiteSpot[], month: number): CountryEntry[] {
  const idx = month - 1;

  // Bucket ALL spots by country so eligibility is judged over the same spot
  // set /deals filters on — not just the mean-wind-enriched subset.
  const buckets = new Map<string, KiteSpot[]>();
  for (const s of spots) {
    const arr = buckets.get(s.country) ?? [];
    arr.push(s);
    buckets.set(s.country, arr);
  }

  const entries: CountryEntry[] = [];
  for (const [country, list] of buckets) {
    // GATE (aligned with /deals): only surface a country if ≥1 of its spots
    // is actually kiteable this month by the same climatology gate
    // findSpotsBestMonths uses. Without this a country could rank here on
    // mean wind yet get filtered to "0 destinations" on /deals — a dead-end.
    if (!list.some((s) => isClimatologyKiteable(s, idx))) continue;

    // The chip + ranking show mean daytime wind, which only the enriched
    // subset carries. A country that's kiteable but has no mean-wind data is
    // skipped (no number to display) — same mean-wind-only display as before.
    const meanWindSpots = list.filter(
      (s) => Number.isFinite(s.meanWindKtsByMonth?.[idx]),
    );
    if (meanWindSpots.length === 0) continue;

    const monthValues = meanWindSpots.map((s) => s.meanWindKtsByMonth![idx]);
    const meanWindKtsForMonth =
      monthValues.reduce((a, b) => a + b, 0) / monthValues.length;

    // Year-round mean per month, averaged across the country's mean-wind spots.
    const monthlyMean: number[] = [];
    for (let m = 0; m < 12; m++) {
      const vals = meanWindSpots
        .map((s) => s.meanWindKtsByMonth![m])
        .filter((v) => Number.isFinite(v));
      monthlyMean.push(vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : 0);
    }

    let peakMonth = 1;
    let peakKt = -Infinity;
    monthlyMean.forEach((v, i) => {
      if (v > peakKt) {
        peakKt = v;
        peakMonth = i + 1;
      }
    });

    // Pick the 3 windiest spots in this country for the chosen month.
    const topSpotNames = [...meanWindSpots]
      .sort(
        (a, b) =>
          (b.meanWindKtsByMonth?.[idx] ?? 0) - (a.meanWindKtsByMonth?.[idx] ?? 0),
      )
      .slice(0, 3)
      .map((s) => s.name);

    entries.push({
      country,
      meanWindKtsForMonth,
      spotCount: meanWindSpots.length,
      peakMonth,
      peakKt,
      topSpotNames,
      monthlyMean,
    });
  }

  entries.sort((a, b) => b.meanWindKtsForMonth - a.meanWindKtsForMonth);
  return entries;
}

interface CountryCardProps {
  entry: CountryEntry;
  month: number;
  windUnit: WindSpeedUnit;
  index: number;
}

function CountryCard({ entry, month, windUnit, index }: CountryCardProps) {
  return (
    <Link
      // /deals supports a country-scoped destination filter via dest_type +
      // dest params. We pass the selected month through `months` (the plural,
      // abbrev-form param DealsClient actually reads → allowedMonthIdxs), so
      // the deals page pins each destination's flex window to THIS month
      // instead of auto-picking its own peak month. A bare `month=` index was
      // silently ignored, which is why a May click landed on Cocos's August.
      href={`/deals?dest_type=country&dest=${encodeURIComponent(entry.country)}&months=${MONTHS[month - 1].toLowerCase()}`}
      className="spotlight-hover glass-card rounded-2xl p-5 group cursor-pointer hover:bg-surface-container-high/50 transition-all duration-300 flex flex-col gap-4"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <span className="text-2xl leading-none shrink-0" aria-hidden>
            {countryToFlag(entry.country)}
          </span>
          <div className="min-w-0">
            <div className="text-[10px] uppercase tracking-widest text-on-surface-variant/60 font-bold">
              #{index + 1} · {entry.spotCount} spot{entry.spotCount > 1 ? "s" : ""}
            </div>
            <div className="text-base font-bold text-on-surface leading-tight truncate">
              {entry.country}
            </div>
          </div>
        </div>
        <div
          className="px-2.5 py-1 rounded-full border text-xs font-bold whitespace-nowrap"
          style={(() => {
            const cs = windChipStyle(entry.meanWindKtsForMonth);
            return { ...cs, borderColor: cs.color };
          })()}
          title={`Average wind in ${MONTHS[month - 1]} (10-yr climatology)`}
        >
          {formatWindSpeed(entry.meanWindKtsForMonth, windUnit)}{" "}
          <span className="font-medium opacity-70">avg</span>
        </div>
      </div>

      <div className="text-[11px] text-on-surface-variant leading-relaxed">
        Peak in <strong className="text-on-surface">{MONTHS[entry.peakMonth - 1]}</strong>
        {" "}at {formatWindSpeed(entry.peakKt, windUnit)}.
        <span className="block text-on-surface-variant/70 mt-1 truncate">
          Top: {entry.topSpotNames.join(" · ")}
        </span>
      </div>

      <div className="mt-auto">
        <Sparkline values={entry.monthlyMean} highlightMonth={month} />
      </div>
    </Link>
  );
}

// ──────────────────────────────────────────────────────────────────────────
// Main explorer
// ──────────────────────────────────────────────────────────────────────────

const VIEW_OPTIONS: { id: ViewMode; label: string; icon: string }[] = [
  { id: "countries", label: "Countries", icon: "public" },
  { id: "spots", label: "Spots", icon: "place" },
  { id: "map", label: "Map", icon: "map" },
];

export function ClimatologyExplorer({ spots }: ClimatologyExplorerProps) {
  const { sportMode } = useSportMode();
  const { profile } = useProfile();
  const windUnit = profile.preferences.windSpeedUnit;
  const now = new Date();
  const [month, setMonth] = useState<number>(now.getMonth() + 1);
  const [pill, setPill] = useState<RegionPill>("All");
  // Default to Countries — cleaner first impression, fewer cards to scan,
  // matches the travel-planning mental model. Users can drill into Spots
  // for the granular view or Map for geographic exploration.
  const [view, setView] = useState<ViewMode>("countries");

  // Filter pool once — same input to all 3 views.
  const pool = useMemo(
    () => spots.filter((s) => spotMatchesPill(s, pill)),
    [spots, pill],
  );

  // Sorted spots for spots + map views. Spots view shows top 10; map shows 30.
  const rankedSpots = useMemo(
    () => rankSpotsByClimatology(pool, month, sportMode, null),
    [pool, month, sportMode],
  );

  const countryEntries = useMemo(
    () => aggregateByCountry(pool, month).slice(0, TOP_COUNTRIES),
    [pool, month],
  );

  const showSportHint = sportMode !== "kite";

  return (
    <section className="mb-24">
      <div className="px-6 md:px-12 mb-6">
        <h2 className="text-xs uppercase tracking-[0.3em] text-tertiary font-bold mb-2">
          Plan ahead
        </h2>
        <h3 className="text-3xl font-headline font-bold">Best wind by month</h3>
        <p className="text-sm text-on-surface-variant mt-1">
          10-year historical averages — pick a month and region to explore.
        </p>
        {showSportHint && (
          <p className="text-[11px] text-on-surface-variant/60 mt-2 italic">
            Showing kite-tuned climatology. Per-sport variants coming soon.
          </p>
        )}
      </div>

      {/* View toggle — Countries / Spots / Map */}
      <div className="px-6 md:px-12 mb-4">
        <div className="inline-flex gap-2 p-1 rounded-xl bg-surface-container/40 border border-outline-variant/20">
          {VIEW_OPTIONS.map((opt) => {
            const active = view === opt.id;
            return (
              <button
                key={opt.id}
                onClick={() => setView(opt.id)}
                className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-[11px] font-bold tracking-widest uppercase transition-all border ${
                  active
                    ? "border-primary bg-primary/10 text-primary"
                    : "border-transparent text-on-surface-variant hover:text-on-surface hover:bg-surface-container-high/40"
                }`}
                aria-pressed={active}
              >
                <span className="material-symbols-outlined text-sm">{opt.icon}</span>
                {opt.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Month strip */}
      <div className="px-6 md:px-12 mb-3">
        <div className="flex gap-2 overflow-x-auto no-scrollbar pb-1">
          {MONTHS.map((m, i) => {
            const monthValue = i + 1;
            const active = month === monthValue;
            return (
              <button
                key={m}
                onClick={() => setMonth(monthValue)}
                className={`shrink-0 px-3.5 py-1.5 rounded-lg text-[11px] font-bold tracking-widest uppercase transition-all border ${
                  active
                    ? "border-2 border-primary bg-primary/10 text-primary"
                    : "border-primary/30 bg-surface-container-highest/20 text-on-surface-variant hover:border-primary/60 hover:bg-primary/5"
                }`}
                aria-pressed={active}
              >
                {m}
              </button>
            );
          })}
        </div>
      </div>

      {/* Region pills */}
      <div className="px-6 md:px-12 mb-8">
        <div className="flex flex-wrap gap-2">
          {REGION_PILLS.map((p) => {
            const active = pill === p;
            return (
              <button
                key={p}
                onClick={() => setPill(p)}
                className={`px-3.5 py-1.5 rounded-full text-[11px] font-bold tracking-widest uppercase transition-all border ${
                  active
                    ? "border-2 border-primary bg-primary/10 text-primary"
                    : "border-primary/30 bg-surface-container-highest/20 text-on-surface-variant hover:border-primary/60 hover:bg-primary/5"
                }`}
                aria-pressed={active}
              >
                {p}
              </button>
            );
          })}
        </div>
      </div>

      {/* Body — switches on view */}
      <div className="px-6 md:px-12">
        {view === "spots" && (
          rankedSpots.length === 0 ? (
            <EmptyState />
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5 gap-5">
              {rankedSpots.slice(0, TOP_SPOTS).map((s, i) => (
                <SpotCard
                  key={s.id}
                  spot={s}
                  month={month}
                  index={i}
                  windUnit={windUnit}
                />
              ))}
            </div>
          )
        )}

        {view === "countries" && (
          countryEntries.length === 0 ? (
            <EmptyState />
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
              {countryEntries.map((e, i) => (
                <CountryCard
                  key={e.country}
                  entry={e}
                  month={month}
                  windUnit={windUnit}
                  index={i}
                />
              ))}
            </div>
          )
        )}

        {view === "map" && (
          rankedSpots.length === 0 ? (
            <EmptyState />
          ) : (
            <div className="rounded-2xl overflow-hidden border border-outline-variant/20 h-[480px] md:h-[560px] bg-surface-container-low">
              <ClimatologyMap
                spots={rankedSpots.slice(0, MAP_SPOTS)}
                month={month}
                windUnit={windUnit}
              />
            </div>
          )
        )}
      </div>
    </section>
  );
}

function EmptyState() {
  return (
    <div className="text-sm text-on-surface-variant py-12 text-center">
      No spots match this combination yet. Try a different region or month.
    </div>
  );
}
