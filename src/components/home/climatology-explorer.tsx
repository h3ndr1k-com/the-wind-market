"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import Image from "next/image";
import { KiteSpot, Region, WindSpeedUnit } from "@/types";
import { rankSpotsByClimatology } from "@/lib/scoring";
import { aggregateByCountry, CountryEntry } from "@/lib/climatology-countries";
import { regionForCountry } from "@/lib/regions";
import { getSpotImage } from "@/lib/spot-images";
import { countryToFlag } from "@/lib/country-flag";
import { formatWindSpeed } from "@/lib/units";
import { windChipStyle, windFillStyle } from "@/lib/wind-color";
import { useSportMode } from "@/components/providers/sport-mode-provider";
import { useProfile } from "@/hooks/useProfile";
import { ClimatologyMap } from "@/components/home/climatology-map";
import { spotPlaceLabel } from "@/lib/spot-label";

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
      prefetch={false}
      className="spotlight-hover glass-card rounded-2xl overflow-hidden group cursor-pointer hover:bg-surface-container-high/50 transition-all duration-300 flex flex-col"
    >
      <div className="relative h-36 w-full bg-surface-container-low">
        <Image
          src={getSpotImage(spot.id)}
          alt={spotPlaceLabel(spot.name, spot.country)}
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
              title={`Average wind in ${MONTHS[month - 1]} (8-yr climatology)`}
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
// Country card
// ──────────────────────────────────────────────────────────────────────────

interface CountryCardProps {
  entry: CountryEntry;
  month: number;
  windUnit: WindSpeedUnit;
  index: number;
}

function CountryCard({ entry, month, windUnit, index }: CountryCardProps) {
  const usesMeanWind = entry.metric === "meanWindKts";
  const chip = usesMeanWind ? (
    <div
      className="px-2.5 py-1 rounded-full border text-xs font-bold whitespace-nowrap"
      style={(() => {
        const cs = windChipStyle(entry.scoreForMonth);
        return { ...cs, borderColor: cs.color };
      })()}
      title={`Average wind in ${MONTHS[month - 1]} (8-yr climatology)`}
    >
      {formatWindSpeed(entry.scoreForMonth, windUnit)}{" "}
      <span className="font-medium opacity-70">avg</span>
    </div>
  ) : (
    <div
      className="px-2.5 py-1 rounded-full border border-primary/30 bg-primary/10 text-primary text-xs font-bold whitespace-nowrap"
      title={`Average kiteable hours/day in ${MONTHS[month - 1]} (8-yr climatology)`}
    >
      {entry.scoreForMonth.toFixed(1)}h/day
    </div>
  );

  const peakLabel = usesMeanWind
    ? formatWindSpeed(entry.peakValue, windUnit)
    : `${entry.peakValue.toFixed(1)}h/day`;

  return (
    <Link
      // Open the spots listing for this country + month — pure wind/spot
      // browsing, NOT the flights/deals search. /spots reads ?country & ?month
      // (0-indexed) and renders every spot in the country ranked by this
      // month's climatology.
      href={`/spots?country=${encodeURIComponent(entry.country)}&month=${month - 1}`}
      prefetch={false}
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
        {chip}
      </div>

      <div className="text-[11px] text-on-surface-variant leading-relaxed">
        Peak in <strong className="text-on-surface">{MONTHS[entry.peakMonth - 1]}</strong>
        {" "}at {peakLabel}.
        <span className="block text-on-surface-variant/70 mt-1 truncate">
          Top: {entry.topSpotNames.join(" · ")}
        </span>
      </div>

      <div className="mt-auto">
        <Sparkline values={entry.monthlySeries} highlightMonth={month} />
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
          8-year historical averages (2017–2024) — pick a month and region to explore.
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
