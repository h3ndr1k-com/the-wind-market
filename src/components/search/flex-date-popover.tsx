"use client";

import { useEffect, useRef, useState } from "react";
import { DayPicker, type DateRange } from "react-day-picker";
import "react-day-picker/style.css";
import { addDays, addMonths, format, parseISO, startOfMonth } from "date-fns";
import { SearchFilters } from "@/types";

// Skyscanner-style date popover: a clean overlay with two tabs — Specific
// dates (range calendar) and Flexible dates (12-month grid). Keeps the search
// bar itself uncluttered; the bar shows only a summary and opens this.
//
// Booking horizon: flight pricing only works ~6 months out
// (FLIGHT_API_MAX_ADVANCE_DAYS=180). The grid shows all 12 months for context
// (so the year is legible, unlike the old wrapping 6-chip strip), but months
// beyond the horizon are disabled with a "closer to date" hint and excluded
// from selection — the /deals scan can't price them.
const BOOKABLE_MONTHS = 6;
const MONTH_NAMES = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

interface FlexDatePopoverProps {
  filters: SearchFilters;
  onChange: (patch: Partial<SearchFilters>) => void;
  onClose: () => void;
}

export function FlexDatePopover({ filters, onChange, onClose }: FlexDatePopoverProps) {
  const [tab, setTab] = useState<"specific" | "flex">(
    filters.dateMode === "flex" ? "flex" : "specific",
  );
  const cardRef = useRef<HTMLDivElement>(null);

  // Close on backdrop click + Escape.
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") onClose();
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);

  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const maxDate = addDays(today, 365);

  // ─── Specific tab: range calendar ──────────────────────────────────────
  const selectedRange: DateRange | undefined =
    filters.departDate
      ? {
          from: parseISO(filters.departDate),
          to: filters.returnDate ? parseISO(filters.returnDate) : undefined,
        }
      : undefined;

  function handleRangeSelect(range: DateRange | undefined) {
    onChange({
      dateMode: "fixed",
      departDate: range?.from ? format(range.from, "yyyy-MM-dd") : "",
      returnDate: range?.to ? format(range.to, "yyyy-MM-dd") : "",
      // Clear flex state so a later toggle is clean.
      flexMonths: [],
    });
  }

  // ─── Flexible tab: 12-month grid ───────────────────────────────────────
  const months = Array.from({ length: 12 }, (_, i) => {
    const d = addMonths(startOfMonth(today), i);
    return {
      monthIdx: d.getMonth(),
      year: d.getFullYear(),
      bookable: i < BOOKABLE_MONTHS,
    };
  });

  function toggleMonth(monthIdx: number) {
    const active = filters.flexMonths.includes(monthIdx);
    const next = active
      ? filters.flexMonths.filter((m) => m !== monthIdx)
      : [...filters.flexMonths, monthIdx];
    onChange({
      dateMode: "flex",
      flexMonths: next,
      // Clear fixed dates so the modes don't fight.
      departDate: "",
      returnDate: "",
    });
  }

  return (
    <div
      className="fixed inset-0 z-[300] flex items-end sm:items-center justify-center bg-black/50 backdrop-blur-sm p-0 sm:p-4"
      onMouseDown={(e) => {
        if (cardRef.current && !cardRef.current.contains(e.target as Node)) onClose();
      }}
    >
      <div
        ref={cardRef}
        role="dialog"
        aria-modal="true"
        aria-label="Choose dates"
        className="w-full sm:max-w-lg max-h-[88vh] overflow-y-auto bg-[#0c162a] border-2 border-white/20 rounded-t-2xl sm:rounded-2xl shadow-2xl"
      >
        {/* Tabs */}
        <div className="sticky top-0 bg-[#0c162a] px-5 pt-5 pb-3 border-b border-white/10">
          <div className="inline-flex gap-1 p-1 rounded-xl bg-surface-container/40 border border-white/10">
            {([
              { id: "specific", label: "Specific dates" },
              { id: "flex", label: "Flexible dates" },
            ] as const).map((t) => (
              <button
                key={t.id}
                onClick={() => setTab(t.id)}
                className={`px-4 py-1.5 rounded-lg text-xs font-bold uppercase tracking-wider transition-colors ${
                  tab === t.id
                    ? "bg-primary text-on-primary"
                    : "text-on-surface/70 hover:text-on-surface"
                }`}
                aria-pressed={tab === t.id}
              >
                {t.label}
              </button>
            ))}
          </div>
        </div>

        <div className="p-5">
          {tab === "specific" ? (
            <div className="flex justify-center">
              <DayPicker
                mode="range"
                selected={selectedRange}
                onSelect={handleRangeSelect}
                disabled={[{ before: today }, { after: maxDate }]}
                numberOfMonths={1}
                modifiersClassNames={{
                  selected: "!bg-primary !text-on-primary",
                  range_middle: "!bg-primary/25 !text-on-surface",
                  today: "font-bold text-primary",
                }}
                className="text-on-surface text-sm [--rdp-accent-color:theme(colors.primary)]"
              />
            </div>
          ) : (
            <div className="space-y-4">
              <div>
                <label className="text-[10px] uppercase font-bold text-tertiary tracking-wider block mb-2">
                  Months I&apos;m free — pick one or more
                </label>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  {months.map(({ monthIdx, year, bookable }) => {
                    const active = filters.flexMonths.includes(monthIdx);
                    return (
                      <button
                        key={`${year}-${monthIdx}`}
                        disabled={!bookable}
                        onClick={() => toggleMonth(monthIdx)}
                        className={`flex flex-col items-center justify-center rounded-xl border px-2 py-3 text-center transition-colors ${
                          !bookable
                            ? "border-white/5 bg-surface-container/20 opacity-50 cursor-not-allowed"
                            : active
                            ? "border-primary bg-primary/15 text-primary"
                            : "border-white/15 bg-surface-container/30 text-on-surface/80 hover:border-primary/50 hover:bg-primary/5"
                        }`}
                      >
                        <span className="text-[10px] text-on-surface-variant/70">{year}</span>
                        <span className="text-sm font-bold">{MONTH_NAMES[monthIdx]}</span>
                        {!bookable && (
                          <span className="text-[9px] text-on-surface-variant/50 mt-0.5 leading-tight">
                            closer to date
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="flex items-center gap-3 px-4 py-3 rounded-xl border border-white/20">
                <span className="material-symbols-outlined text-tertiary text-xl">date_range</span>
                <div className="flex-1">
                  <label className="text-[10px] uppercase font-bold text-tertiary tracking-wider block mb-0.5">
                    Trip length (days)
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={60}
                    placeholder="e.g. 7"
                    value={filters.tripLength ?? ""}
                    onChange={(e) =>
                      onChange({
                        dateMode: "flex",
                        tripLength: e.target.value ? Number(e.target.value) : null,
                      })
                    }
                    className="bg-transparent w-full text-sm font-medium text-on-surface placeholder:text-on-surface/55 outline-none"
                  />
                </div>
              </div>

              <p className="text-[11px] text-on-surface-variant/60">
                We&apos;ll find the best wind in your months, then the best-priced
                flight window across them.
              </p>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="sticky bottom-0 bg-[#0c162a] px-5 py-4 border-t border-white/10 flex justify-end">
          <button
            onClick={onClose}
            className="bg-primary hover:bg-primary/90 text-on-primary font-bold px-8 py-2.5 rounded-xl text-sm uppercase tracking-wider transition-colors"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
