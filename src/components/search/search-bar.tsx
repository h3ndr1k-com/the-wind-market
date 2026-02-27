"use client";

import { useState, useRef, useEffect, useCallback } from "react";
import { DayPicker, DateRange as DayPickerRange } from "react-day-picker";
import { format, addMonths } from "date-fns";
import { UserLocation, DateRange, Airport, SearchMode, TripDuration, FlexibleHorizon } from "@/types";
import { REGIONS } from "@/lib/spots-data";
import { searchAirports } from "@/lib/airports-data";

interface SpecificSearchParams {
  mode: "specific";
  dateRange: DateRange;
  departureAirport?: Airport;
  region?: string;
}

interface FlexibleSearchParams {
  mode: "flexible";
  horizon: FlexibleHorizon;
  tripDuration: TripDuration;
  departureAirport?: Airport;
  region?: string;
}

export type SearchParams = SpecificSearchParams | FlexibleSearchParams;

interface SearchBarProps {
  onSearch: (params: SearchParams) => void;
  onLocationToggle: () => void;
  userLocation: UserLocation | null;
  locationLoading: boolean;
}

const ALL_REGIONS = ["All", ...Object.keys(REGIONS)];

const HORIZON_OPTIONS: { value: FlexibleHorizon; label: string }[] = [
  { value: 1, label: "1 month" },
  { value: 3, label: "3 months" },
  { value: 6, label: "6 months" },
];

const DURATION_OPTIONS: { value: TripDuration; label: string }[] = [
  { value: 7, label: "1 week" },
  { value: 10, label: "10 days" },
  { value: 14, label: "2 weeks" },
];

export function SearchBar({
  onSearch,
  onLocationToggle,
  userLocation,
  locationLoading,
}: SearchBarProps) {
  // Search mode
  const [mode, setMode] = useState<SearchMode>("specific");

  // Specific dates state
  const [dateRange, setDateRange] = useState<DayPickerRange | undefined>();
  const [calendarOpen, setCalendarOpen] = useState(false);
  const calendarRef = useRef<HTMLDivElement>(null);

  // Flexible dates state
  const [horizon, setHorizon] = useState<FlexibleHorizon>(3);
  const [tripDuration, setTripDuration] = useState<TripDuration>(14);

  // Shared state
  const [airportQuery, setAirportQuery] = useState("");
  const [selectedAirport, setSelectedAirport] = useState<Airport | undefined>();
  const [airportResults, setAirportResults] = useState<Airport[]>([]);
  const [airportDropdownOpen, setAirportDropdownOpen] = useState(false);
  const airportRef = useRef<HTMLDivElement>(null);
  const [selectedRegion, setSelectedRegion] = useState("All");

  const today = new Date();
  const maxDate = addMonths(today, 3);

  // Close dropdowns on outside click
  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      if (calendarRef.current && !calendarRef.current.contains(e.target as Node)) {
        setCalendarOpen(false);
      }
      if (airportRef.current && !airportRef.current.contains(e.target as Node)) {
        setAirportDropdownOpen(false);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  const handleAirportInput = useCallback((value: string) => {
    setAirportQuery(value);
    setSelectedAirport(undefined);
    if (value.length >= 1) {
      setAirportResults(searchAirports(value));
      setAirportDropdownOpen(true);
    } else {
      setAirportResults([]);
      setAirportDropdownOpen(false);
    }
  }, []);

  function handleAirportSelect(airport: Airport) {
    setSelectedAirport(airport);
    setAirportQuery(`${airport.iata} – ${airport.city}`);
    setAirportDropdownOpen(false);
  }

  function handleDateSelect(range: DayPickerRange | undefined) {
    setDateRange(range);
    if (range?.from && range?.to) {
      setCalendarOpen(false);
    }
  }

  function handleSearch() {
    const region = selectedRegion === "All" ? undefined : selectedRegion;

    if (mode === "specific") {
      if (!dateRange?.from || !dateRange?.to) return;
      onSearch({
        mode: "specific",
        dateRange: { from: dateRange.from, to: dateRange.to },
        departureAirport: selectedAirport,
        region,
      });
    } else {
      onSearch({
        mode: "flexible",
        horizon,
        tripDuration,
        departureAirport: selectedAirport,
        region,
      });
    }
  }

  const canSearch = mode === "flexible" || (dateRange?.from && dateRange?.to);

  return (
    <section className="relative max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 -mt-8 z-10">
      <div className="bg-white rounded-2xl shadow-xl border border-slate-200 p-4 md:p-6">
        {/* Mode toggle */}
        <div className="flex gap-1 mb-4 p-1 bg-slate-100 rounded-xl w-fit">
          <button
            onClick={() => setMode("specific")}
            className={`px-4 py-2 rounded-lg text-sm font-medium transition-colors ${
              mode === "specific"
                ? "bg-white text-slate-900 shadow-sm"
                : "text-slate-500 hover:text-slate-700"
            }`}
          >
            I know my dates
          </button>
          <button
            onClick={() => setMode("flexible")}
            className={`px-4 py-2 rounded-lg text-sm font-medium transition-colors ${
              mode === "flexible"
                ? "bg-white text-slate-900 shadow-sm"
                : "text-slate-500 hover:text-slate-700"
            }`}
          >
            I&apos;m flexible
          </button>
        </div>

        {/* Row 1: Main inputs */}
        <div className="flex flex-col lg:flex-row items-stretch lg:items-end gap-3">
          {mode === "specific" ? (
            /* Date range picker */
            <div className="relative flex-1 min-w-0" ref={calendarRef}>
              <label className="block text-xs font-medium text-slate-500 mb-1">
                Travel dates
              </label>
              <button
                onClick={() => setCalendarOpen(!calendarOpen)}
                className="w-full text-left px-4 py-3 rounded-xl border border-slate-200 hover:border-kite-400 focus:outline-none focus:ring-2 focus:ring-kite-500 transition-colors text-sm"
              >
                {dateRange?.from && dateRange?.to ? (
                  <span className="text-slate-900 font-medium">
                    {format(dateRange.from, "MMM d")} – {format(dateRange.to, "MMM d, yyyy")}
                  </span>
                ) : dateRange?.from ? (
                  <span className="text-slate-600">
                    {format(dateRange.from, "MMM d")} – <span className="text-slate-400">pick return</span>
                  </span>
                ) : (
                  <span className="text-slate-400">Select dates (up to 3 months)</span>
                )}
              </button>

              {calendarOpen && (
                <div className="absolute top-full left-0 mt-2 bg-white rounded-xl shadow-2xl border border-slate-200 p-3 z-50">
                  <DayPicker
                    mode="range"
                    selected={dateRange}
                    onSelect={handleDateSelect}
                    numberOfMonths={2}
                    disabled={[{ before: today }, { after: maxDate }]}
                    modifiersClassNames={{
                      selected: "!bg-kite-500 !text-white rounded-lg",
                      range_start: "!bg-kite-600 !text-white rounded-l-lg",
                      range_end: "!bg-kite-600 !text-white rounded-r-lg",
                      range_middle: "!bg-kite-100 !text-kite-900",
                      today: "font-bold text-kite-600",
                    }}
                    className="text-sm"
                  />
                  {dateRange?.from && !dateRange?.to && (
                    <p className="text-xs text-slate-400 text-center mt-2 pb-1">
                      Now pick your return date
                    </p>
                  )}
                </div>
              )}
            </div>
          ) : (
            /* Flexible mode: horizon + duration selectors */
            <>
              <div className="flex-1 min-w-0">
                <label className="block text-xs font-medium text-slate-500 mb-1">
                  Search window
                </label>
                <div className="flex gap-1 p-1 bg-slate-50 rounded-xl border border-slate-200">
                  {HORIZON_OPTIONS.map((opt) => (
                    <button
                      key={opt.value}
                      onClick={() => setHorizon(opt.value)}
                      className={`flex-1 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors ${
                        horizon === opt.value
                          ? "bg-kite-500 text-white shadow-sm"
                          : "text-slate-500 hover:text-slate-700 hover:bg-white"
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex-1 min-w-0">
                <label className="block text-xs font-medium text-slate-500 mb-1">
                  Trip length
                </label>
                <div className="flex gap-1 p-1 bg-slate-50 rounded-xl border border-slate-200">
                  {DURATION_OPTIONS.map((opt) => (
                    <button
                      key={opt.value}
                      onClick={() => setTripDuration(opt.value)}
                      className={`flex-1 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors ${
                        tripDuration === opt.value
                          ? "bg-kite-500 text-white shadow-sm"
                          : "text-slate-500 hover:text-slate-700 hover:bg-white"
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>
            </>
          )}

          {/* Departure airport (shared) */}
          <div className="relative flex-1 min-w-0" ref={airportRef}>
            <label className="block text-xs font-medium text-slate-500 mb-1">
              Flying from
            </label>
            <input
              type="text"
              value={airportQuery}
              onChange={(e) => handleAirportInput(e.target.value)}
              onFocus={() => {
                if (airportResults.length > 0) setAirportDropdownOpen(true);
              }}
              placeholder="Airport or city (e.g. JFK, London)"
              className="w-full px-4 py-3 rounded-xl border border-slate-200 hover:border-kite-400 focus:outline-none focus:ring-2 focus:ring-kite-500 transition-colors text-sm text-slate-900 placeholder:text-slate-400"
            />
            {selectedAirport && (
              <button
                onClick={() => {
                  setAirportQuery("");
                  setSelectedAirport(undefined);
                  setAirportResults([]);
                }}
                className="absolute right-3 top-[calc(50%+4px)] text-slate-400 hover:text-slate-600"
              >
                <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
                </svg>
              </button>
            )}

            {airportDropdownOpen && airportResults.length > 0 && (
              <div className="absolute top-full left-0 right-0 mt-1 bg-white rounded-xl shadow-2xl border border-slate-200 max-h-64 overflow-y-auto z-50">
                {airportResults.map((airport) => (
                  <button
                    key={airport.iata}
                    onClick={() => handleAirportSelect(airport)}
                    className="w-full text-left px-4 py-2.5 hover:bg-kite-50 transition-colors first:rounded-t-xl last:rounded-b-xl"
                  >
                    <div className="flex items-center gap-3">
                      <span className="text-sm font-bold text-kite-600 w-10">{airport.iata}</span>
                      <div className="min-w-0 flex-1">
                        <p className="text-sm text-slate-900 truncate">{airport.city}</p>
                        <p className="text-xs text-slate-400 truncate">{airport.name}</p>
                      </div>
                      <span className="text-xs text-slate-400 shrink-0">{airport.country}</span>
                    </div>
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Location toggle */}
          <div className="flex items-end shrink-0">
            <button
              onClick={onLocationToggle}
              disabled={locationLoading}
              className={`flex items-center gap-2 px-4 py-3 rounded-xl border text-sm font-medium transition-colors whitespace-nowrap ${
                userLocation
                  ? "border-kite-200 bg-kite-50 text-kite-700"
                  : "border-slate-200 text-slate-600 hover:border-kite-400 hover:text-kite-600"
              }`}
            >
              <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M17.657 16.657L13.414 20.9a1.998 1.998 0 01-2.827 0l-4.244-4.243a8 8 0 1111.314 0z" />
                <path strokeLinecap="round" strokeLinejoin="round" d="M15 11a3 3 0 11-6 0 3 3 0 016 0z" />
              </svg>
              {locationLoading
                ? "Locating..."
                : userLocation
                  ? "Location on"
                  : "My location"}
            </button>
          </div>

          {/* Search button */}
          <div className="flex items-end shrink-0">
            <button
              onClick={handleSearch}
              disabled={!canSearch}
              className="w-full lg:w-auto px-8 py-3 rounded-xl bg-kite-500 text-white font-semibold hover:bg-kite-600 focus:outline-none focus:ring-2 focus:ring-kite-500 focus:ring-offset-2 disabled:opacity-40 disabled:cursor-not-allowed transition-colors text-sm"
            >
              {mode === "flexible" ? "Discover trips" : "Find wind"}
            </button>
          </div>
        </div>

        {/* Row 2: Region filter tabs */}
        <div className="flex gap-2 overflow-x-auto mt-4 pt-3 border-t border-slate-100 -mx-1 px-1">
          <span className="text-xs font-medium text-slate-400 self-center mr-1 shrink-0">Region:</span>
          {ALL_REGIONS.map((region) => (
            <button
              key={region}
              onClick={() => setSelectedRegion(region)}
              className={`px-3 py-1.5 rounded-full text-xs font-medium whitespace-nowrap transition-colors ${
                selectedRegion === region
                  ? "bg-kite-500 text-white"
                  : "bg-slate-100 text-slate-500 hover:bg-slate-200 hover:text-slate-700"
              }`}
            >
              {region}
            </button>
          ))}
        </div>
      </div>
    </section>
  );
}
