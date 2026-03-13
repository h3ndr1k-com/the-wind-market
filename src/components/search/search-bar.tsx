"use client";

import { useState, useRef, useEffect } from "react";
import { DayPicker } from "react-day-picker";
import { format, addDays } from "date-fns";

interface SearchBarProps {
  onSearch: (date: Date) => void;
  onLocationToggle: () => void;
  userLocation: null;
  locationLoading: boolean;
  onSixMonthsSearch?: () => void;
}

export function SearchBar({
  onSearch,
  onSixMonthsSearch,
}: SearchBarProps) {
  const [selectedDate, setSelectedDate] = useState<Date | undefined>();
  const [calendarOpen, setCalendarOpen] = useState(false);
  const calendarRef = useRef<HTMLDivElement>(null);

  const today = new Date();
  const maxDate = addDays(today, 15);

  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      if (calendarRef.current && !calendarRef.current.contains(e.target as Node)) {
        setCalendarOpen(false);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  function handleSelect(date: Date | undefined) {
    setSelectedDate(date);
    setCalendarOpen(false);
    if (date) onSearch(date);
  }

  return (
    <section className="relative max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 -mt-8 z-10">
      <div className="bg-white rounded-2xl shadow-xl border border-slate-200 p-4 md:p-6">
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
          {/* Date picker */}
          <div className="relative flex-1" ref={calendarRef}>
            <label className="block text-xs font-medium text-slate-500 mb-1">
              When do you want to kite?
            </label>
            <button
              onClick={() => setCalendarOpen(!calendarOpen)}
              className="w-full text-left px-4 py-3 rounded-xl border border-slate-200 hover:border-kite-400 focus:outline-none focus:ring-2 focus:ring-kite-500 transition-colors text-sm"
            >
              {selectedDate ? (
                <span className="text-slate-900 font-medium">
                  {format(selectedDate, "EEE, MMM d, yyyy")}
                </span>
              ) : (
                <span className="text-slate-400">Pick a date (next 16 days)</span>
              )}
            </button>

            {calendarOpen && (
              <div className="absolute top-full left-0 mt-2 bg-white rounded-xl shadow-2xl border border-slate-200 p-3 z-50">
                <DayPicker
                  mode="single"
                  selected={selectedDate}
                  onSelect={handleSelect}
                  disabled={[
                    { before: today },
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
          <div className="flex items-end">
            <button
              onClick={() => selectedDate && onSearch(selectedDate)}
              disabled={!selectedDate}
              className="w-full sm:w-auto px-8 py-3 rounded-xl bg-kite-500 text-white font-semibold hover:bg-kite-600 focus:outline-none focus:ring-2 focus:ring-kite-500 focus:ring-offset-2 disabled:opacity-40 disabled:cursor-not-allowed transition-colors text-sm"
            >
              Search
            </button>
          </div>
        </div>

        {/* Next 6 Months Option */}
        <div className="mt-5 pt-5 border-t border-slate-100 flex items-center justify-center">
          <button
            onClick={() => onSixMonthsSearch && onSixMonthsSearch()}
            className="group flex flex-col sm:flex-row items-center gap-2 text-sm font-medium text-slate-600 hover:text-kite-600 transition-all bg-slate-50 hover:bg-kite-50 px-6 py-3 rounded-xl border border-transparent shadow-sm hover:border-kite-200"
          >
            <span className="text-xl group-hover:scale-110 transition-transform">🌍</span>
            <span>I&apos;d like to travel in the next six months, find the best options</span>
          </button>
        </div>
      </div>
    </section>
  );
}
