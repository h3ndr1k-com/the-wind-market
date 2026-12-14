"use client";

import { SetHomeTripContext } from "@/contexts/home-trip";
import { useContext, useCallback, useState, useMemo, useEffect, memo } from "react";
import { useRouter } from "next/navigation";
import {
  SearchFilters,
  DestinationType,
  Region,
  KiteSpot,
} from "@/types";
import { AirportAutocomplete } from "@/components/ui/airport-autocomplete";
import { monthIdxToAbbrev, ymdLocal } from "@/lib/utils";
import { FLEX_DATES_ENABLED } from "@/lib/feature-flags";
import { FlexDatePopover } from "@/components/search/flex-date-popover";
import { CurrencyFilterSelect } from "@/components/search/currency-filter-select";
import { currencyForAirport, FALLBACK_CURRENCY } from "@/lib/airport-currencies";
import { format, parseISO } from "date-fns";
import { spotPlaceLabel } from "@/lib/spot-label";

const REGIONS: Region[] = [
  "North America",
  "Caribbean",
  "Central America",
  "South America",
  "Europe",
  "Africa",
  "Middle East",
  "Asia",
  "Oceania",
];

const DEFAULT_FILTERS: SearchFilters = {
  destinationType: "world",
  destinationValue: "",
  // Flex on hold (src/lib/feature-flags.ts) → specific dates by default.
  dateMode: FLEX_DATES_ENABLED ? "flex" : "fixed",
  departDate: "",
  returnDate: "",
  tripLength: null,
  flexMonths: [],
  waterFlat: false,
  waterWave: false,
  skillBeginner: false,
  skillIntermediate: false,
  skillAdvanced: false,
  minWindSpeed: null,
  minRidingTimePct: null,
  maxStops: null,
  maxDurationHrs: null,
  maxPriceUsd: null,
  preferredAirlines: [],
  maxTripLength: null,
  displayCurrency: null,
};

interface SearchWindowProps {
  spots: KiteSpot[];
  origin: string;
  onOriginChange: (iata: string) => void;
  onOriginFieldFocus?: () => void;
}

const FILTERS_STORAGE_KEY = "kite_search_filters";

const DEST_SELECT_BASE =
  "bg-transparent border border-primary/30 rounded-md px-2 py-1 outline-none focus-visible:outline-none cursor-pointer";
const DEST_TYPE_SELECT = `${DEST_SELECT_BASE} text-xs font-bold text-primary uppercase shrink-0`;
const DEST_VALUE_SELECT = `${DEST_SELECT_BASE} flex-1 min-w-0 text-sm font-medium text-on-surface`;

// ~450 <option>s. Memoised so any other SearchWindow state update (e.g. a date
// change) doesn't rebuild the whole spot dropdown list.
const SpotOptions = memo(function SpotOptions({
  spots,
}: {
  spots: { id: string; name: string; country: string }[];
}) {
  return (
    <>
      {spots.map((s) => (
        <option key={s.id} value={s.id}>
          {spotPlaceLabel(s.name, s.country, " — ")}
        </option>
      ))}
    </>
  );
});

export function SearchWindow({
  spots,
  origin,
  onOriginChange,
  onOriginFieldFocus,
}: SearchWindowProps) {
  const router = useRouter();
  const [filters, setFilters] = useState<SearchFilters>(DEFAULT_FILTERS);
  const [mounted, setMounted] = useState(false);
  const [showDest, setShowDest] = useState(false);
  const [showOptions, setShowOptions] = useState(false);
  const [dateOpen, setDateOpen] = useState(false);

  const setTrip = useContext(SetHomeTripContext);
  const { dateMode, departDate, returnDate } = filters;
  useEffect(() => {
    if (!mounted) return;
    const dated = dateMode === "fixed" && departDate && returnDate;
    setTrip?.(dated ? { origin, depart: departDate, returnDate } : { origin });
  }, [mounted, setTrip, origin, dateMode, departDate, returnDate]);

  // Restore persisted filters on mount (SSR-safe: only touches localStorage client-side)
  useEffect(() => {
    try {
      const stored = localStorage.getItem(FILTERS_STORAGE_KEY);
      if (stored) {
        const parsed = JSON.parse(stored) as Partial<SearchFilters>;
        // Flex state persists again (single-month mode). Old multi-month
        // selections from before the scope cut collapse to their first month.
        if (parsed.dateMode === "flex" && (parsed.flexMonths?.length ?? 0) > 1) {
          parsed.flexMonths = [parsed.flexMonths![0]];
        }
        if (parsed.departDate && parsed.departDate < ymdLocal(new Date())) {
          parsed.departDate = "";
          parsed.returnDate = "";
        }
        // Incomplete fixed dates used to leave Find Deals disabled. Coerce
        // back to the Worldwide + flexible default so the CTA always works.
        if (
          FLEX_DATES_ENABLED &&
          parsed.dateMode !== "flex" &&
          (!parsed.departDate || !parsed.returnDate)
        ) {
          parsed.dateMode = "flex";
        }
        if (!FLEX_DATES_ENABLED) {
          parsed.dateMode = "fixed";
          parsed.flexMonths = [];
        }
        // eslint-disable-next-line react-hooks/set-state-in-effect -- SSR hydration: localStorage isn't available during render, so the canonical Next.js pattern is to mirror it into state on mount.
        setFilters((prev) => ({ ...prev, ...parsed }));
      }
    } catch {
      // private mode or corrupted JSON — safe fallback to defaults
    }
    setMounted(true);
  }, []);

  // Persist filters whenever they change (skip before mount to avoid clobbering with defaults)
  useEffect(() => {
    if (!mounted) return;
    try {
      localStorage.setItem(FILTERS_STORAGE_KEY, JSON.stringify(filters));
    } catch {
      // private mode — fail silently; in-session state still works
    }
  }, [filters, mounted]);

  // Derive unique countries and spot names from data
  const countries = useMemo(
    () => [...new Set(spots.map((s) => s.country))].sort(),
    [spots]
  );
  const spotNames = useMemo(
    () => spots.map((s) => ({ id: s.id, name: s.name, country: s.country })).sort((a, b) => a.name.localeCompare(b.name)),
    [spots]
  );

  const update = useCallback((patch: Partial<SearchFilters>) => {
    setFilters((prev) => ({ ...prev, ...patch }));
  }, []);

  const closeDatePicker = useCallback(() => setDateOpen(false), []);

  function handleSearch() {
    // Flex on hold: dates are required. The CTA stays enabled (see the
    // always-enabled note on the button) — it opens the date picker instead.
    if (!FLEX_DATES_ENABLED && (!filters.departDate || !filters.returnDate)) {
      update({ dateMode: "fixed" });
      setDateOpen(true);
      return;
    }
    const params = new URLSearchParams();
    if (origin) params.set("origin", origin);
    params.set("dest_type", filters.destinationType);
    if (filters.destinationValue) params.set("dest", filters.destinationValue);
    // One enabled CTA: Worldwide + flexible dates is the default. If the user
    // is still on Specific dates but hasn't picked both ends, search flex
    // rather than disabling the button.
    const dateMode =
      filters.dateMode === "fixed" && filters.departDate && filters.returnDate
        ? "fixed"
        : "flex";
    params.set("date_mode", dateMode);
    // Only forward depart/return when the user is actually in fixed mode.
    // Without this gate, flex searches inherited stale dates from
    // localStorage (or from a previous fixed-mode session in the same tab),
    // and the /deals page interpreted the URL as fixed-dates — pinning every
    // result to one date window and dropping the result count to 1.
    if (dateMode === "fixed") {
      if (filters.departDate) params.set("depart", filters.departDate);
      if (filters.returnDate) params.set("return", filters.returnDate);
    }
    if (filters.tripLength) params.set("trip_len", String(filters.tripLength));
    // Only forward month chips when in flex mode AND user narrowed from "Any".
    // Empty array = "Any" = omit param (preserves today's default behavior).
    if (dateMode === "flex" && filters.flexMonths.length > 0) {
      const abbrevs = [...filters.flexMonths]
        .sort((a, b) => a - b)
        .map(monthIdxToAbbrev);
      params.set("months", abbrevs.join(","));
    }
    if (filters.minWindSpeed) params.set("min_wind", String(filters.minWindSpeed));
    if (filters.minRidingTimePct) params.set("min_ride", String(filters.minRidingTimePct));

    // Water conditions
    const water = [filters.waterFlat && "flat", filters.waterWave && "wave"].filter(Boolean);
    if (water.length) params.set("water", water.join(","));

    // Skill levels
    const skills = [
      filters.skillBeginner && "beginner",
      filters.skillIntermediate && "intermediate",
      filters.skillAdvanced && "advanced",
    ].filter(Boolean);
    if (skills.length) params.set("skill", skills.join(","));

    // Flight filters
    if (filters.maxStops != null) params.set("max_stops", String(filters.maxStops));
    if (filters.maxDurationHrs) params.set("max_dur", String(filters.maxDurationHrs));
    if (filters.maxPriceUsd) params.set("max_price", String(filters.maxPriceUsd));
    if (filters.displayCurrency) params.set("currency", filters.displayCurrency);

    router.push(`/deals?${params.toString()}`);
  }

  // Single-line summary shown on the "When" trigger so the bar stays clean.
  const dateSummary = useMemo(() => {
    if (FLEX_DATES_ENABLED && filters.dateMode === "flex") {
      const tl = `${filters.tripLength ?? 7} days`;
      if (filters.flexMonths.length === 0) return `Flexible · any month · ${tl}`;
      const labels = [...filters.flexMonths].sort((a, b) => a - b).map(monthIdxToAbbrev);
      return `Flexible · ${labels.join(", ")} · ${tl}`;
    }
    if (filters.departDate && filters.returnDate) {
      return `${format(parseISO(filters.departDate), "d MMM")} → ${format(parseISO(filters.returnDate), "d MMM")}`;
    }
    return "Add dates";
  }, [filters]);

  // Active-filter counts surfaced on the Kite/Flight segments so a collapsed
  // bar still tells you whether filters are applied ("Any" vs "N active").
  const kiteCount =
    (filters.waterFlat ? 1 : 0) +
    (filters.waterWave ? 1 : 0) +
    (filters.skillBeginner ? 1 : 0) +
    (filters.skillIntermediate ? 1 : 0) +
    (filters.skillAdvanced ? 1 : 0) +
    (filters.minWindSpeed != null ? 1 : 0) +
    (filters.minRidingTimePct != null ? 1 : 0);
  const flightCount =
    (filters.maxStops != null ? 1 : 0) +
    (filters.maxDurationHrs ? 1 : 0) +
    (filters.maxPriceUsd ? 1 : 0) +
    (filters.preferredAirlines.length > 0 ? 1 : 0) +
    (filters.maxTripLength ? 1 : 0);
  const optionsCount = kiteCount + flightCount;

  // Short destination label for the Destination segment summary.
  const destSummary = useMemo(() => {
    if (filters.destinationType === "world") return "Worldwide";
    if (!filters.destinationValue) {
      return filters.destinationType === "region"
        ? "Any region"
        : filters.destinationType === "country"
          ? "Any country"
          : "Any spot";
    }
    if (filters.destinationType === "spot") {
      return spotNames.find((s) => s.id === filters.destinationValue)?.name ?? "Spot";
    }
    return filters.destinationValue;
  }, [filters.destinationType, filters.destinationValue, spotNames]);

  // Always-enabled CTA: handleSearch coerces incomplete fixed dates to flex
  // (P0 audit). Do not reintroduce a disabled state here.
  const findDealsButton = (className: string) => (
    <button type="button" onClick={handleSearch} className={className}>
      <span className="material-symbols-outlined">search</span>
      <span>Find Deals</span>
    </button>
  );

  return (
    <div className="w-full" data-search-ready={mounted ? "true" : "false"}>
      {/* Solid dark blue, NOT a glass card — unified single surface so the
          inner fields (which now have no background, just borders) sit on
          one consistent color rather than nested translucent layers. */}
      <div className="rounded-2xl border-2 border-white/60 bg-[#0c162a]">
        {/* ─── PRIMARY SEARCH — one continuous bar: a single row on desktop,
            stacked segments on mobile. Vertical dividers between fields on
            desktop become horizontal dividers when stacked. The Find Deals
            CTA lives inside the bar (inset on desktop, full-width on mobile)
            so the whole thing reads as one search bar, not many rows. */}
        <div className="flex flex-col lg:flex-row lg:items-stretch">
          {/* Departure — IATA airport via autocomplete. Writes through to
              `origin` (useOriginAirport), the same source the /deals page
              reads. Editable downstream: the user can clear and re-type
              on /deals to fly from a different city. */}
          <div className="flex items-center gap-3 px-4 py-3 lg:py-4 flex-[1.6] min-w-0 border-b-2 lg:border-b-0 lg:border-r-2 border-white/40">
            <span className="material-symbols-outlined text-tertiary text-xl">flight_takeoff</span>
            <div className="flex-1 min-w-0">
              <label className="text-[10px] uppercase font-bold text-tertiary tracking-wider block mb-0.5">
                Departure
              </label>
              <AirportAutocomplete
                value={origin}
                onChange={onOriginChange}
                onFocus={onOriginFieldFocus}
                placeholder="City or airport"
                className="bg-transparent w-full text-sm font-medium text-on-surface placeholder:text-on-surface/55 outline-none"
              />
            </div>
          </div>

          {/* Destination — panel opens in this column (inline on mobile/tablet,
              absolute dropdown under the field on desktop). */}
          <div className="relative flex flex-col flex-1 min-w-0 border-b-2 lg:border-b-0 lg:border-r-2 border-white/40">
            <button
              type="button"
              onClick={() => setShowDest((v) => !v)}
              className="flex items-center gap-3 px-4 py-3 lg:py-4 w-full min-w-0 text-left hover:bg-white/5 transition-colors"
            >
              <span className="material-symbols-outlined text-tertiary text-xl">pin_drop</span>
              <div className="flex-1 min-w-0">
                <span className="text-[10px] uppercase font-bold text-tertiary tracking-wider block mb-0.5">
                  Destination
                </span>
                <span className="text-sm font-medium text-on-surface truncate block">
                  {destSummary}
                </span>
              </div>
              <span
                className={`material-symbols-outlined text-on-surface-variant text-lg transition-transform ${
                  showDest ? "rotate-180" : ""
                }`}
              >
                expand_more
              </span>
            </button>

            <div
              className={`transition-all duration-300 max-lg:overflow-hidden ${
                showDest
                  ? "max-lg:max-h-[200px] opacity-100 visible"
                  : "max-lg:max-h-0 opacity-0 invisible max-lg:pointer-events-none"
              } lg:absolute lg:top-full lg:left-0 lg:right-0 lg:z-30 lg:max-h-none lg:overflow-visible ${
                showDest ? "lg:opacity-100 lg:visible" : "lg:opacity-0 lg:invisible lg:pointer-events-none"
              }`}
            >
              <div className="px-4 lg:px-4 py-4 border-t-2 lg:border-2 border-white/40 lg:rounded-b-xl lg:bg-[#0c162a] lg:shadow-2xl lg:shadow-black/30">
                <div>
                  <span className="text-[10px] uppercase font-bold text-tertiary tracking-wider block mb-2">
                    Destination
                  </span>
                  <div className="flex gap-2 items-center px-4 py-3 rounded-xl border-2 border-white/40 w-full">
                    <span className="material-symbols-outlined text-tertiary text-xl shrink-0">pin_drop</span>
                    <select
                      value={filters.destinationType}
                      onChange={(e) =>
                        update({
                          destinationType: e.target.value as DestinationType,
                          destinationValue: "",
                        })
                      }
                      className={DEST_TYPE_SELECT}
                    >
                      <option value="world">World</option>
                      <option value="region">Region</option>
                      <option value="country">Country</option>
                      <option value="spot">Spot</option>
                    </select>
                    {filters.destinationType === "region" && (
                      <select
                        value={filters.destinationValue}
                        onChange={(e) => update({ destinationValue: e.target.value })}
                        className={DEST_VALUE_SELECT}
                      >
                        <option value="">All regions</option>
                        {REGIONS.map((r) => (
                          <option key={r} value={r}>{r}</option>
                        ))}
                      </select>
                    )}
                    {filters.destinationType === "country" && (
                      <select
                        value={filters.destinationValue}
                        onChange={(e) => update({ destinationValue: e.target.value })}
                        className={DEST_VALUE_SELECT}
                      >
                        <option value="">All countries</option>
                        {countries.map((c) => (
                          <option key={c} value={c}>{c}</option>
                        ))}
                      </select>
                    )}
                    {filters.destinationType === "spot" && (
                      <select
                        value={filters.destinationValue}
                        onChange={(e) => update({ destinationValue: e.target.value })}
                        className={`${DEST_VALUE_SELECT} truncate`}
                      >
                        <option value="">Any spot</option>
                        <SpotOptions spots={spotNames} />
                      </select>
                    )}
                    {filters.destinationType === "world" && (
                      <span className="text-sm text-on-surface-variant">Worldwide</span>
                    )}
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* When — opens the specific / flexible dates popover directly. */}
          <button
            type="button"
            onClick={() => setDateOpen(true)}
            className="flex items-center gap-3 px-4 py-3 lg:py-4 flex-1 min-w-0 text-left border-b-2 lg:border-b-0 lg:border-r-2 border-white/40 hover:bg-white/5 transition-colors"
          >
            <span className="material-symbols-outlined text-tertiary text-xl">event</span>
            <div className="flex-1 min-w-0">
              <span className="text-[10px] uppercase font-bold text-tertiary tracking-wider block mb-0.5">
                When
              </span>
              <span className="text-sm font-medium text-on-surface truncate block">
                {dateSummary}
              </span>
            </div>
            <span className="material-symbols-outlined text-on-surface-variant text-lg">expand_more</span>
          </button>

          {/* Options — kite + flight filters behind one settings wheel.
              Narrower than the other fields to free width for Departure. */}
          <button
            type="button"
            onClick={() => setShowOptions((v) => !v)}
            className="flex items-center gap-3 px-4 py-3 lg:py-4 flex-[0.7] min-w-0 text-left border-b-2 lg:border-b-0 lg:border-r-2 border-white/40 hover:bg-white/5 transition-colors"
          >
            <span className="material-symbols-outlined text-tertiary text-xl">settings</span>
            <div className="flex-1 min-w-0">
              <span className="text-[10px] uppercase font-bold text-tertiary tracking-wider block mb-0.5">
                Options
              </span>
              <span className="text-sm font-medium text-on-surface truncate block">
                {optionsCount ? `${optionsCount} active` : "Any"}
              </span>
            </div>
            <span
              className={`material-symbols-outlined text-on-surface-variant text-lg transition-transform ${
                showOptions ? "rotate-180" : ""
              }`}
            >
              expand_more
            </span>
          </button>

          {/* Find Deals — inline at the right end of the bar on desktop when
              panels are collapsed. Hidden on mobile/tablet (bottom CTA below). */}
          {!showOptions &&
            findDealsButton(
              "hidden lg:flex shrink-0 items-center justify-center gap-2 px-8 py-0 bg-primary hover:bg-primary/90 text-on-primary font-bold text-sm uppercase tracking-wider transition-colors overflow-hidden rounded-r-2xl"
            )}
        </div>

        {dateOpen && (
          <FlexDatePopover
            filters={filters}
            onChange={update}
            onClose={closeDatePicker}
          />
        )}

        {/* Options panel — kite + flight filters behind one settings wheel. */}
        <div
          className={`overflow-hidden transition-all duration-300 ${
            showOptions ? "max-h-[1200px] opacity-100" : "max-h-0 opacity-0"
          }`}
        >
          <div className="px-5 md:px-6 py-5 border-t-2 border-white/40 space-y-6">
            {/* Kite */}
            <div className="space-y-4">
              <div className="flex items-center gap-2">
                <span className="material-symbols-outlined text-primary text-lg">kitesurfing</span>
                <span className="text-[10px] font-bold uppercase tracking-[0.2em] text-on-surface-variant">
                  Kite
                </span>
              </div>
              {/* Water + Skill */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {/* Water conditions */}
                <div>
                  <span className="text-[10px] uppercase font-bold text-tertiary tracking-wider block mb-2">
                    Water Conditions
                  </span>
                  <div className="flex gap-2">
                    <button
                      onClick={() => update({ waterFlat: !filters.waterFlat })}
                      className={`px-4 py-2 rounded-lg text-xs font-bold uppercase border-2 transition-colors ${
                        filters.waterFlat
                          ? "bg-primary/20 border-primary text-primary"
                          : "bg-surface-container border-outline-variant/50 text-on-surface/80 hover:text-on-surface"
                      }`}
                    >
                      Flat
                    </button>
                    <button
                      onClick={() => update({ waterWave: !filters.waterWave })}
                      className={`px-4 py-2 rounded-lg text-xs font-bold uppercase border-2 transition-colors ${
                        filters.waterWave
                          ? "bg-primary/20 border-primary text-primary"
                          : "bg-surface-container border-outline-variant/50 text-on-surface/80 hover:text-on-surface"
                      }`}
                    >
                      Wave
                    </button>
                  </div>
                </div>

                {/* Skill level */}
                <div>
                  <span className="text-[10px] uppercase font-bold text-tertiary tracking-wider block mb-2">
                    Skill Level
                  </span>
                  <div className="flex gap-2">
                    {(["Beginner", "Intermediate", "Advanced"] as const).map((level) => {
                      const key = `skill${level}` as keyof SearchFilters;
                      return (
                        <button
                          key={level}
                          onClick={() => update({ [key]: !filters[key] })}
                          className={`px-3 py-2 rounded-lg text-xs font-bold uppercase border-2 transition-colors ${
                            filters[key]
                              ? "bg-primary/20 border-primary text-primary"
                              : "bg-surface-container border-outline-variant/50 text-on-surface/80 hover:text-on-surface"
                          }`}
                        >
                          {level}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              {/* Min wind + Min riding */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div className="flex items-center gap-3 px-4 py-3 rounded-xl border-2 border-white/40">
                  <span className="material-symbols-outlined text-tertiary text-xl">air</span>
                  <div className="flex-1">
                    <label className="text-[10px] uppercase font-bold text-tertiary tracking-wider block mb-0.5">
                      Min Wind Speed (kts)
                    </label>
                    <input
                      type="number"
                      min={0}
                      max={50}
                      placeholder="e.g. 15"
                      value={filters.minWindSpeed ?? ""}
                      onChange={(e) =>
                        update({ minWindSpeed: e.target.value ? Number(e.target.value) : null })
                      }
                      className="bg-transparent w-full text-sm font-medium text-on-surface placeholder:text-on-surface/55 outline-none"
                    />
                  </div>
                </div>
                <div className="flex items-center gap-3 px-4 py-3 rounded-xl border-2 border-white/40">
                  <span className="material-symbols-outlined text-tertiary text-xl">speed</span>
                  <div className="flex-1">
                    <label className="text-[10px] uppercase font-bold text-tertiary tracking-wider block mb-0.5">
                      Min Riding Time (%)
                    </label>
                    <input
                      type="number"
                      min={0}
                      max={100}
                      placeholder="e.g. 50"
                      value={filters.minRidingTimePct ?? ""}
                      onChange={(e) =>
                        update({
                          minRidingTimePct: e.target.value ? Number(e.target.value) : null,
                        })
                      }
                      className="bg-transparent w-full text-sm font-medium text-on-surface placeholder:text-on-surface/55 outline-none"
                    />
                  </div>
                </div>
              </div>
            </div>
            {/* Flight */}
            <div className="space-y-3 pt-5 border-t border-white/10">
              <div className="flex items-center gap-2">
                <span className="material-symbols-outlined text-primary text-lg">flight</span>
                <span className="text-[10px] font-bold uppercase tracking-[0.2em] text-on-surface-variant">
                  Flight
                </span>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                {/* Stops */}
                <div className="flex items-center gap-3 px-4 py-3 rounded-xl border-2 border-white/40">
                  <div className="flex-1">
                    <label className="text-[10px] uppercase font-bold text-tertiary tracking-wider block mb-0.5">
                      Max Stops
                    </label>
                    <select
                      value={filters.maxStops ?? ""}
                      onChange={(e) =>
                        update({ maxStops: e.target.value ? Number(e.target.value) : null })
                      }
                      className="bg-transparent w-full text-sm font-medium text-on-surface outline-none"
                    >
                      <option value="">Any</option>
                      <option value="0">Non-stop</option>
                      <option value="1">1 stop</option>
                      <option value="2">2 stops</option>
                    </select>
                  </div>
                </div>

                {/* Max Duration */}
                <div className="flex items-center gap-3 px-4 py-3 rounded-xl border-2 border-white/40">
                  <div className="flex-1">
                    <label className="text-[10px] uppercase font-bold text-tertiary tracking-wider block mb-0.5">
                      Max Duration (hrs)
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={48}
                      placeholder="e.g. 12"
                      value={filters.maxDurationHrs ?? ""}
                      onChange={(e) =>
                        update({
                          maxDurationHrs: e.target.value ? Number(e.target.value) : null,
                        })
                      }
                      className="bg-transparent w-full text-sm font-medium text-on-surface placeholder:text-on-surface/55 outline-none"
                    />
                  </div>
                </div>

                {/* Display currency */}
                <div className="flex items-center gap-3 px-4 py-3 rounded-xl border-2 border-white/40 md:col-span-3">
                  <div className="flex-1">
                    <label className="text-[10px] uppercase font-bold text-tertiary tracking-wider block mb-0.5">
                      Prices in
                    </label>
                    <CurrencyFilterSelect
                      value={filters.displayCurrency}
                      autoLabel={
                        origin
                          ? `Auto (${currencyForAirport(origin.toUpperCase()) || FALLBACK_CURRENCY})`
                          : "Auto (from origin)"
                      }
                      onChange={(code) => update({ displayCurrency: code })}
                      className="bg-transparent w-full text-sm font-medium text-on-surface outline-none border-0 p-0"
                    />
                  </div>
                </div>

                {/* Max Price */}
                <div className="flex items-center gap-3 px-4 py-3 rounded-xl border-2 border-white/40">
                  <div className="flex-1">
                    <label className="text-[10px] uppercase font-bold text-tertiary tracking-wider block mb-0.5">
                      Max Price (USD)
                    </label>
                    <input
                      type="number"
                      min={0}
                      step={50}
                      placeholder="e.g. 500"
                      value={filters.maxPriceUsd ?? ""}
                      onChange={(e) =>
                        update({ maxPriceUsd: e.target.value ? Number(e.target.value) : null })
                      }
                      className="bg-transparent w-full text-sm font-medium text-on-surface placeholder:text-on-surface/55 outline-none"
                    />
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {/* Airlines */}
                <div className="flex items-center gap-3 px-4 py-3 rounded-xl border-2 border-white/40">
                  <div className="flex-1">
                    <label className="text-[10px] uppercase font-bold text-tertiary tracking-wider block mb-0.5">
                      Preferred Airlines
                    </label>
                    <input
                      type="text"
                      placeholder="e.g. KLM, Ryanair"
                      value={filters.preferredAirlines.join(", ")}
                      onChange={(e) =>
                        update({
                          preferredAirlines: e.target.value
                            .split(",")
                            .map((s) => s.trim())
                            .filter(Boolean),
                        })
                      }
                      className="bg-transparent w-full text-sm font-medium text-on-surface placeholder:text-on-surface/55 outline-none"
                    />
                  </div>
                </div>

                {/* Max trip length */}
                <div className="flex items-center gap-3 px-4 py-3 rounded-xl border-2 border-white/40">
                  <div className="flex-1">
                    <label className="text-[10px] uppercase font-bold text-tertiary tracking-wider block mb-0.5">
                      Max Trip Length (days)
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={90}
                      placeholder="e.g. 14"
                      value={filters.maxTripLength ?? ""}
                      onChange={(e) =>
                        update({
                          maxTripLength: e.target.value ? Number(e.target.value) : null,
                        })
                      }
                      className="bg-transparent w-full text-sm font-medium text-on-surface placeholder:text-on-surface/55 outline-none"
                    />
                  </div>
                </div>
              </div>
            </div>
          </div>

        </div>

        {/* Find Deals — always last: full-width on mobile/tablet, and on
            desktop whenever an expand panel (e.g. Options) is open. */}
        {findDealsButton(
          `flex shrink-0 items-center justify-center gap-2 px-8 py-4 w-full bg-primary hover:bg-primary/90 text-on-primary font-bold text-sm uppercase tracking-wider transition-colors overflow-hidden rounded-b-2xl ${
            showOptions ? "lg:flex" : "lg:hidden"
          }`
        )}
      </div>

      {/* Wind AI is now the single NL wind assistant. */}
    </div>
  );
}
