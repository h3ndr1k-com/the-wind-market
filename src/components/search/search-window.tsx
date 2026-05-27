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

// Flex-mode month chip strip horizon — keep in sync with FLEX_HORIZON_MONTHS
// in /deals/DealsClient.tsx. They MUST match: the chip strip can only filter
// to months the deals page actually scans, and showing a 7th chip would
// surface options the deals page silently drops.
const FLEX_MONTH_HORIZON = 6;
const SHORT_MONTH_NAMES = [
  "Jan", "Feb", "Mar", "Apr", "May", "Jun",
  "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
];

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
  dateMode: "fixed",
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
  const [showKiteAdvanced, setShowKiteAdvanced] = useState(false);
  const [showFlightAdvanced, setShowFlightAdvanced] = useState(false);

  // Restore persisted filters on mount (SSR-safe: only touches localStorage client-side)
  useEffect(() => {
    try {
      const stored = localStorage.getItem(FILTERS_STORAGE_KEY);
      if (stored) {
        const parsed = JSON.parse(stored) as Partial<SearchFilters>;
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
    params.set("date_mode", filters.dateMode);
    // Only forward depart/return when the user is actually in fixed mode.
    // Without this gate, flex searches inherited stale dates from
    // localStorage (or from a previous fixed-mode session in the same tab),
    // and the /deals page interpreted the URL as fixed-dates — pinning every
    // result to one date window and dropping the result count to 1.
    if (filters.dateMode === "fixed") {
      if (filters.departDate) params.set("depart", filters.departDate);
      if (filters.returnDate) params.set("return", filters.returnDate);
    }
    if (filters.tripLength) params.set("trip_len", String(filters.tripLength));
    // Only forward month chips when in flex mode AND user narrowed from "Any".
    // Empty array = "Any" = omit param (preserves today's default behavior).
    if (filters.dateMode === "flex" && filters.flexMonths.length > 0) {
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

  const canSearch = filters.dateMode === "flex"
    ? !!filters.tripLength
    : !!filters.departDate && !!filters.returnDate;

  return (
    <div className="w-full">
      {/* Solid dark blue, NOT a glass card — unified single surface so the
          inner fields (which now have no background, just borders) sit on
          one consistent color rather than nested translucent layers. */}
      <div className="rounded-2xl overflow-hidden border-2 border-white/20 bg-[#0c162a]">
        {/* ─── BASIC ─── */}
        <div className="p-5 md:p-6 space-y-4">
          <h3 className="text-xs font-bold uppercase tracking-[0.2em] text-primary mb-4">
            Search
          </h3>

          {/* Row 1: Departure + Destination */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {/* Departure — IATA airport via autocomplete. Writes through to
                `origin` (useOriginAirport), the same source the /deals page
                reads. Editable downstream: the user can clear and re-type
                on /deals to fly from a different city. */}
            <div className="flex items-center gap-3 px-4 py-3 rounded-xl border border-white/20">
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

            {/* Destination */}
            <div className="flex items-center gap-3 px-4 py-3 rounded-xl border border-white/20">
              <span className="material-symbols-outlined text-tertiary text-xl">pin_drop</span>
              <div className="flex-1">
                <label className="text-[10px] uppercase font-bold text-tertiary tracking-wider block mb-0.5">
                  Destination
                </label>
                <div className="flex gap-2 items-center">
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
                      className="bg-transparent flex-1 text-sm font-medium text-on-surface outline-none"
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
                      className="bg-transparent flex-1 text-sm font-medium text-on-surface outline-none"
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
                      // truncate clips long spot names ("Atlantis Bonaire —
                      // Bonaire") so the native browser chevron stays visible
                      // at the right edge — matches the Region/Country selects.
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

          {/* Row 2: When */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            {/* Date mode toggle */}
            <div className="flex items-center gap-3 px-4 py-3 rounded-xl border border-white/20">
              <span className="material-symbols-outlined text-tertiary text-xl">event</span>
              <div className="flex-1">
                <label className="text-[10px] uppercase font-bold text-tertiary tracking-wider block mb-1">
                  When
                </label>
                <div className="flex gap-1">
                  <button
                    onClick={() =>
                      update({
                        dateMode: "fixed",
                        // Clear flex-mode state so a later toggle back to Flex
                        // surfaces a clean "Any" default, not stale chips lit
                        // from an earlier session.
                        flexMonths: [],
                      })
                    }
                    className={`px-3 py-1 rounded-md text-xs font-bold uppercase transition-colors ${
                      filters.dateMode === "fixed"
                        ? "bg-primary text-on-primary"
                        : "bg-surface-container text-on-surface/80 hover:text-on-surface"
                    }`}
                  >
                    Fixed
                  </button>
                  <button
                    onClick={() =>
                      update({
                        dateMode: "flex",
                        // Clear any fixed-mode dates carried in state so the
                        // user sees a clean flex search — and so a later
                        // toggle back to Fixed doesn't surface stale dates
                        // from a session several days old.
                        departDate: "",
                        returnDate: "",
                      })
                    }
                    className={`px-3 py-1 rounded-md text-xs font-bold uppercase transition-colors ${
                      filters.dateMode === "flex"
                        ? "bg-primary text-on-primary"
                        : "bg-surface-container text-on-surface/80 hover:text-on-surface"
                    }`}
                  >
                    Flex
                  </button>
                </div>
              </div>
            </div>

            {filters.dateMode === "fixed" ? (
              <>
                {/* Depart date */}
                <div className="flex items-center gap-3 px-4 py-3 rounded-xl border border-white/20">
                  <span className="material-symbols-outlined text-tertiary text-xl">calendar_today</span>
                  <div className="flex-1">
                    <label className="text-[10px] uppercase font-bold text-tertiary tracking-wider block mb-0.5">
                      Departure
                    </label>
                    <input
                      type="date"
                      value={filters.departDate}
                      onChange={(e) => update({ departDate: e.target.value })}
                      className="bg-transparent w-full text-sm font-medium text-on-surface outline-none"
                    />
                  </div>
                </div>
                {/* Return date */}
                <div className="flex items-center gap-3 px-4 py-3 rounded-xl border border-white/20">
                  <span className="material-symbols-outlined text-tertiary text-xl">event_repeat</span>
                  <div className="flex-1">
                    <label className="text-[10px] uppercase font-bold text-tertiary tracking-wider block mb-0.5">
                      Return
                    </label>
                    <input
                      type="date"
                      value={filters.returnDate}
                      onChange={(e) => update({ returnDate: e.target.value })}
                      className="bg-transparent w-full text-sm font-medium text-on-surface outline-none"
                    />
                  </div>
                </div>
              </>
            ) : (
              <>
                {/* Month chips — pick 1+ of the next 6 months or "Any" */}
                <div className="flex items-start gap-3 px-4 py-3 rounded-xl border border-white/20">
                  <span className="material-symbols-outlined text-tertiary text-xl mt-0.5">calendar_month</span>
                  <div className="flex-1 min-w-0">
                    <label className="text-[10px] uppercase font-bold text-tertiary tracking-wider block mb-1.5">
                      Months I'm Free
                    </label>
                    <div className="flex flex-wrap gap-1.5">
                      <button
                        onClick={() => update({ flexMonths: [] })}
                        className={`px-3 py-1 rounded-md text-xs font-bold uppercase transition-colors ${
                          filters.flexMonths.length === 0
                            ? "bg-primary text-on-primary"
                            : "bg-surface-container text-on-surface/80 hover:text-on-surface"
                        }`}
                      >
                        Any
                      </button>
                      {Array.from({ length: FLEX_MONTH_HORIZON }).map((_, i) => {
                        const now = new Date();
                        const mIdx = (now.getMonth() + i) % 12;
                        const active = filters.flexMonths.includes(mIdx);
                        return (
                          <button
                            key={`flex-month-${mIdx}`}
                            onClick={() => {
                              const next = active
                                ? filters.flexMonths.filter((m) => m !== mIdx)
                                : [...filters.flexMonths, mIdx];
                              update({ flexMonths: next });
                            }}
                            className={`px-3 py-1 rounded-md text-xs font-bold uppercase transition-colors ${
                              active
                                ? "bg-primary text-on-primary"
                                : "bg-surface-container text-on-surface/80 hover:text-on-surface"
                            }`}
                          >
                            {SHORT_MONTH_NAMES[mIdx]}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>
                {/* Trip length */}
                <div className="flex items-center gap-3 px-4 py-3 rounded-xl border border-white/20">
                  <span className="material-symbols-outlined text-tertiary text-xl">date_range</span>
                  <div className="flex-1">
                    <label className="text-[10px] uppercase font-bold text-tertiary tracking-wider block mb-0.5">
                      Trip Length (days)
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={60}
                      placeholder="e.g. 7"
                      value={filters.tripLength ?? ""}
                      onChange={(e) =>
                        update({ tripLength: e.target.value ? Number(e.target.value) : null })
                      }
                      className="bg-transparent w-full text-sm font-medium text-on-surface placeholder:text-on-surface/55 outline-none"
                    />
                  </div>
                </div>
              </>
            )}
          </div>

        </div>

        {/* ─── ADVANCED — KITE ─── */}
        <div className="border-t border-outline-variant/15">
          <button
            onClick={() => setShowKiteAdvanced(!showKiteAdvanced)}
            className="w-full flex items-center justify-between px-5 md:px-6 py-3 hover:bg-surface-container-low/30 transition-colors"
          >
            <div className="flex items-center gap-2">
              <span className="material-symbols-outlined text-primary text-lg">kitesurfing</span>
              <span className="text-[10px] font-bold uppercase tracking-[0.2em] text-on-surface-variant">
                Kite Options
              </span>
            </div>
            <span
              className={`material-symbols-outlined text-on-surface-variant text-lg transition-transform ${
                showKiteAdvanced ? "rotate-180" : ""
              }`}
            >
              expand_more
            </span>
          </button>

          <div
            className={`overflow-hidden transition-all duration-300 ${
              showKiteAdvanced ? "max-h-[500px] opacity-100" : "max-h-0 opacity-0"
            }`}
          >
            <div className="px-5 md:px-6 pb-5 space-y-4">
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
                      className={`px-4 py-2 rounded-lg text-xs font-bold uppercase border transition-colors ${
                        filters.waterFlat
                          ? "bg-primary/20 border-primary text-primary"
                          : "bg-surface-container border-outline-variant/30 text-on-surface/80 hover:text-on-surface"
                      }`}
                    >
                      Flat
                    </button>
                    <button
                      onClick={() => update({ waterWave: !filters.waterWave })}
                      className={`px-4 py-2 rounded-lg text-xs font-bold uppercase border transition-colors ${
                        filters.waterWave
                          ? "bg-primary/20 border-primary text-primary"
                          : "bg-surface-container border-outline-variant/30 text-on-surface/80 hover:text-on-surface"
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
                          className={`px-3 py-2 rounded-lg text-xs font-bold uppercase border transition-colors ${
                            filters[key]
                              ? "bg-primary/20 border-primary text-primary"
                              : "bg-surface-container border-outline-variant/30 text-on-surface/80 hover:text-on-surface"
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
                <div className="flex items-center gap-3 px-4 py-3 rounded-xl border border-white/20">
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
                <div className="flex items-center gap-3 px-4 py-3 rounded-xl border border-white/20">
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
          </div>
        </div>

        {/* ─── ADVANCED — FLIGHT ─── */}
        <div className="border-t border-outline-variant/15">
          <button
            onClick={() => setShowFlightAdvanced(!showFlightAdvanced)}
            className="w-full flex items-center justify-between px-5 md:px-6 py-3 hover:bg-surface-container-low/30 transition-colors"
          >
            <div className="flex items-center gap-2">
              <span className="material-symbols-outlined text-primary text-lg">flight</span>
              <span className="text-[10px] font-bold uppercase tracking-[0.2em] text-on-surface-variant">
                Flight Options
              </span>
            </div>
            <span
              className={`material-symbols-outlined text-on-surface-variant text-lg transition-transform ${
                showFlightAdvanced ? "rotate-180" : ""
              }`}
            >
              expand_more
            </span>
          </button>

          <div
            className={`overflow-hidden transition-all duration-300 ${
              showFlightAdvanced ? "max-h-[500px] opacity-100" : "max-h-0 opacity-0"
            }`}
          >
            <div className="px-5 md:px-6 pb-5 space-y-3">
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                {/* Stops */}
                <div className="flex items-center gap-3 px-4 py-3 rounded-xl border border-white/20">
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
                <div className="flex items-center gap-3 px-4 py-3 rounded-xl border border-white/20">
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
                <div className="flex items-center gap-3 px-4 py-3 rounded-xl border border-white/20">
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
                <div className="flex items-center gap-3 px-4 py-3 rounded-xl border border-white/20">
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
                <div className="flex items-center gap-3 px-4 py-3 rounded-xl border border-white/20">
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

        {/* ─── SEARCH BUTTON ─── */}
        <div className="p-5 md:p-6 border-t border-outline-variant/15 flex justify-center">
          <button
            onClick={handleSearch}
            disabled={!canSearch}
            className="bg-primary hover:bg-primary/90 text-on-primary font-bold px-10 py-4 rounded-xl transition-all flex items-center justify-center gap-3 disabled:opacity-40 disabled:cursor-not-allowed text-sm uppercase tracking-wider"
          >
            <span className="material-symbols-outlined">search</span>
            <span>Find Deals</span>
            <span className="material-symbols-outlined text-sm">payments</span>
          </button>
        </div>
      </div>
    </div>
  );
}
