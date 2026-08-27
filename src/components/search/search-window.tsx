"use client";

import { useState, useMemo, useEffect } from "react";
import { useRouter } from "next/navigation";
import {
  SearchFilters,
  DestinationType,
  Region,
  KiteSpot,
} from "@/types";
import { AirportAutocomplete } from "@/components/ui/airport-autocomplete";
import { monthIdxToAbbrev } from "@/lib/utils";
import { FlexDatePopover } from "@/components/search/flex-date-popover";
import { format, parseISO } from "date-fns";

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
  dateMode: "flex",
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
};

interface SearchWindowProps {
  spots: KiteSpot[];
  origin: string;
  onOriginChange: (iata: string) => void;
}

const FILTERS_STORAGE_KEY = "kite_search_filters";

export function SearchWindow({ spots, origin, onOriginChange }: SearchWindowProps) {
  const router = useRouter();
  const [filters, setFilters] = useState<SearchFilters>(DEFAULT_FILTERS);
  const [mounted, setMounted] = useState(false);
  const [showDest, setShowDest] = useState(false);
  const [showOptions, setShowOptions] = useState(false);
  const [dateOpen, setDateOpen] = useState(false);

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
        // Incomplete fixed dates used to leave Find Deals disabled. Coerce
        // back to the Worldwide + flexible default so the CTA always works.
        if (
          parsed.dateMode !== "flex" &&
          (!parsed.departDate || !parsed.returnDate)
        ) {
          parsed.dateMode = "flex";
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

  function update(patch: Partial<SearchFilters>) {
    setFilters((prev) => ({ ...prev, ...patch }));
  }

  function handleSearch() {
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

    router.push(`/deals?${params.toString()}`);
  }

  // Single-line summary shown on the "When" trigger so the bar stays clean.
  const dateSummary = useMemo(() => {
    if (filters.dateMode === "flex") {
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

  return (
    <div className="w-full">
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
                placeholder="City or airport"
                className="bg-transparent w-full text-sm font-medium text-on-surface placeholder:text-on-surface/55 outline-none"
              />
            </div>
          </div>

          {/* Destination — opens the destination panel below the bar. */}
          <button
            type="button"
            onClick={() => setShowDest((v) => !v)}
            className="flex items-center gap-3 px-4 py-3 lg:py-4 flex-1 min-w-0 text-left border-b-2 lg:border-b-0 lg:border-r-2 border-white/40 hover:bg-white/5 transition-colors"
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

          {/* Find Deals — inline blue block at the right end of the bar
              (full-height on desktop, full-width on mobile), Skyscanner-style. */}
          <button
            type="button"
            onClick={handleSearch}
            className="shrink-0 flex items-center justify-center gap-2 px-8 py-4 lg:py-0 bg-primary hover:bg-primary/90 text-on-primary font-bold text-sm uppercase tracking-wider transition-colors rounded-br-[14px] rounded-bl-[14px] lg:rounded-bl-none lg:rounded-tr-[14px]"
          >
            <span className="material-symbols-outlined">search</span>
            <span>Find Deals</span>
          </button>
        </div>

        {dateOpen && (
          <FlexDatePopover
            filters={filters}
            onChange={update}
            onClose={() => setDateOpen(false)}
          />
        )}

        {/* Destination panel — type + value selectors. */}
        <div
          className={`overflow-hidden transition-all duration-300 ${
            showDest ? "max-h-[200px] opacity-100" : "max-h-0 opacity-0"
          }`}
        >
          <div className="px-5 md:px-6 py-5 border-t-2 border-white/40">
            <div>
              <span className="text-[10px] uppercase font-bold text-tertiary tracking-wider block mb-2">
                Destination
              </span>
              <div className="flex gap-2 items-center px-4 py-3 rounded-xl border-2 border-white/40 md:max-w-md">
                <span className="material-symbols-outlined text-tertiary text-xl">pin_drop</span>
                <select
                  value={filters.destinationType}
                  onChange={(e) =>
                    update({
                      destinationType: e.target.value as DestinationType,
                      destinationValue: "",
                    })
                  }
                  className="bg-transparent text-xs font-bold text-primary uppercase border border-primary/30 rounded-md px-2 py-1 outline-none cursor-pointer"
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
                    className="bg-transparent flex-1 min-w-0 text-sm font-medium text-on-surface outline-none"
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
                    className="bg-transparent flex-1 min-w-0 text-sm font-medium text-on-surface outline-none"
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
                    className="bg-transparent flex-1 min-w-0 text-sm font-medium text-on-surface outline-none truncate"
                  >
                    <option value="">Any spot</option>
                    {spotNames.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name} — {s.country}
                      </option>
                    ))}
                  </select>
                )}
                {filters.destinationType === "world" && (
                  <span className="text-sm text-on-surface-variant">Worldwide</span>
                )}
              </div>
            </div>
          </div>
        </div>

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
      </div>
    </div>
  );
}
