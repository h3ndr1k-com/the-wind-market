"use client";

import { useState, useRef, useEffect } from "react";
import { DayPicker } from "react-day-picker";
import { format, addDays } from "date-fns";
import { UserLocation } from "@/types";
import { findNearestAirport } from "@/lib/utils";

interface SearchBarProps {
  onSearch: (departDate: Date, returnDate: Date) => void;
  onLocationToggle: () => void;
  userLocation: UserLocation | null;
  locationLoading: boolean;
}

export function SearchBar({
  onSearch,
  onLocationToggle,
  userLocation,
  locationLoading,
}: SearchBarProps) {
  const [departDate, setDepartDate] = useState<Date | undefined>();
  const [returnDate, setReturnDate] = useState<Date | undefined>();
  const [activeCalendar, setActiveCalendar] = useState<"depart" | "return" | null>(null);
  const calendarRef = useRef<HTMLDivElement>(null);

  const today = new Date();
  const maxDate = addDays(today, 365);

  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      if (calendarRef.current && !calendarRef.current.contains(e.target as Node)) {
        setActiveCalendar(null);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  function handleDepartSelect(date: Date | undefined) {
    setDepartDate(date);
    setActiveCalendar(null);
    if (date && returnDate && date >= returnDate) {
      setReturnDate(undefined);
    }
    if (date && !returnDate) {
      setTimeout(() => setActiveCalendar("return"), 150);
    }
  }

  function handleReturnSelect(date: Date | undefined) {
    setReturnDate(date);
    setActiveCalendar(null);
  }

  function handleSearchClick() {
    if (departDate && returnDate) {
      onSearch(departDate, returnDate);
    }
  }

  const nearestAirport = userLocation
    ? findNearestAirport(userLocation.lat, userLocation.lon)
    : null;

  const canSearch = !!departDate && !!returnDate;

  return (
    <section className="relative max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 -mt-8 z-10">
      <div className="bg-surface-bright rounded-2xl shadow-xl border border-outline p-2 md:p-3">
        <div className="flex flex-col sm:flex-row items-stretch" ref={calendarRef}>
          {/* Location */}
          <button
            onClick={onLocationToggle}
            className="flex items-center gap-2 px-4 py-3 min-h-[56px] rounded-xl hover:bg-surface-container-low active:bg-surface-container transition-colors text-left sm:border-r border-outline min-w-0 sm:min-w-[200px]"
          >
            <svg
              className={`w-5 h-5 flex-shrink-0 ${userLocation ? "text-kite-500" : "text-on-surface-variant"}`}
              fill="none"
              viewBox="0 0 24 24"
              strokeWidth={1.5}
              stroke="currentColor"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                d="M15 10.5a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z"
              />
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                d="M19.5 10.5c0 7.142-7.5 11.25-7.5 11.25S4.5 17.642 4.5 10.5a7.5 7.5 0 1 1 15 0Z"
              />
            </svg>
            {locationLoading ? (
              <span className="text-sm text-on-surface-variant">Detecting...</span>
            ) : nearestAirport ? (
              <div className="min-w-0">
                <p className="text-xs text-on-surface-variant leading-tight">From</p>
                <p className="text-sm font-medium text-on-surface truncate">
                  {nearestAirport.code} — {nearestAirport.city}
                </p>
              </div>
            ) : (
              <div className="min-w-0">
                <p className="text-xs text-on-surface-variant leading-tight">From</p>
                <p className="text-sm font-medium text-kite-600">Use my location</p>
              </div>
            )}
          </button>

          {/* Depart date */}
          <div className="relative flex-1 sm:border-r border-outline">
            <button
              onClick={() => setActiveCalendar(activeCalendar === "depart" ? null : "depart")}
              className="w-full text-left px-4 py-3 min-h-[56px] rounded-xl hover:bg-surface-container-low active:bg-surface-container transition-colors"
            >
              <p className="text-xs text-on-surface-variant leading-tight">Depart</p>
              {departDate ? (
                <p className="text-sm font-medium text-on-surface">
                  {format(departDate, "EEE, MMM d")}
                </p>
              ) : (
                <p className="text-sm text-on-surface-variant">Pick a date</p>
              )}
            </button>

            {activeCalendar === "depart" && (
              <div className="absolute top-full left-0 right-0 sm:right-auto mt-2 mx-auto sm:mx-0 max-w-[min(360px,calc(100vw-1rem))] bg-surface-bright rounded-xl shadow-2xl border border-outline p-3 z-50">
                <DayPicker
                  mode="single"
                  selected={departDate}
                  onSelect={handleDepartSelect}
                  disabled={[{ before: today }, { after: maxDate }]}
                  modifiersClassNames={{
                    selected: "!bg-kite-500 !text-white rounded-lg",
                    today: "font-bold text-kite-600",
                  }}
                  className="text-sm"
                />
              </div>
            )}
          </div>

          {/* Return date */}
          <div className="relative flex-1 sm:border-r border-outline">
            <button
              onClick={() => setActiveCalendar(activeCalendar === "return" ? null : "return")}
              className="w-full text-left px-4 py-3 min-h-[56px] rounded-xl hover:bg-surface-container-low active:bg-surface-container transition-colors"
            >
              <p className="text-xs text-on-surface-variant leading-tight">Return</p>
              {returnDate ? (
                <p className="text-sm font-medium text-on-surface">
                  {format(returnDate, "EEE, MMM d")}
                </p>
              ) : (
                <p className="text-sm text-on-surface-variant">Pick a date</p>
              )}
            </button>

            {activeCalendar === "return" && (
              <div className="absolute top-full left-0 right-0 sm:left-auto sm:right-0 mt-2 mx-auto sm:mx-0 max-w-[min(360px,calc(100vw-1rem))] bg-surface-bright rounded-xl shadow-2xl border border-outline p-3 z-50">
                <DayPicker
                  mode="single"
                  selected={returnDate}
                  onSelect={handleReturnSelect}
                  disabled={[
                    { before: departDate ? addDays(departDate, 1) : today },
                    { after: maxDate },
                  ]}
                  modifiersClassNames={{
                    selected: "!bg-kite-500 !text-white rounded-lg",
                    today: "font-bold text-kite-600",
                  }}
                  className="text-sm"
                />
              </div>
            )}
          </div>

          {/* Search button */}
          <div className="flex items-center px-2 py-2 sm:py-0">
            <button
              onClick={handleSearchClick}
              disabled={!canSearch}
              className="w-full sm:w-auto px-8 min-h-[48px] sm:min-h-[44px] rounded-xl bg-kite-500 text-white font-semibold hover:bg-kite-600 active:scale-[0.98] focus:outline-none focus:ring-2 focus:ring-kite-500 focus:ring-offset-2 disabled:opacity-40 disabled:cursor-not-allowed transition-all text-sm"
            >
              Search
            </button>
          </div>
        </div>
      </div>
    </section>
  );
}
