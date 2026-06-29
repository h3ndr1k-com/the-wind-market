"use client";

import { useEffect, useRef, useState, type CSSProperties } from "react";
import { createPortal } from "react-dom";
import { DayPicker, type DateRange } from "react-day-picker";
import "react-day-picker/style.css";
import { addDays, format, parseISO } from "date-fns";
import { SearchFilters } from "@/types";

// Theme react-day-picker through ITS OWN CSS variables instead of slapping
// `!bg-primary` on the cell — the latter painted a square behind the
// library's circular day button, producing the "circle inside a square" look.
// Setting the accent vars lets rdp render one clean shape (filled primary
// ends, translucent primary range bar).
const RDP_THEME: CSSProperties = {
  "--rdp-accent-color": "var(--color-primary)",
  "--rdp-accent-background-color":
    "color-mix(in srgb, var(--color-primary) 22%, transparent)",
  "--rdp-today-color": "var(--color-primary)",
} as CSSProperties;

// Skyscanner-style date popover: a clean overlay with a specific-dates range
// calendar. Keeps the search bar uncluttered; the bar shows only a summary and
// opens this.
//
// FLEX: phase 2 — the "Flexible dates" (12-month grid) tab is disabled. Flex
// search multiplies date-combos × destinations (the combinatorial blow-up that
// breaks real pricing), so V1 is fixed-dates only. The flex tab + month grid
// return once the background price index lands.

interface FlexDatePopoverProps {
  filters: SearchFilters;
  onChange: (patch: Partial<SearchFilters>) => void;
  onClose: () => void;
}

export function FlexDatePopover({ filters, onChange, onClose }: FlexDatePopoverProps) {
  const cardRef = useRef<HTMLDivElement>(null);
  // Portal target (document.body) only exists client-side. Gate render on mount
  // so SSR and first hydration paint render nothing — no mismatch.
  const [mounted, setMounted] = useState(false);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- canonical client-mount gate for createPortal.
    setMounted(true);
  }, []);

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

  if (!mounted) return null;

  return createPortal(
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
        {/* Header: mobile grab-handle + title + explicit close. The X is the
            always-reachable dismiss control; the footer's Done button sits at
            the screen bottom where it's easy to miss on a phone.
            FLEX: phase 2 — the Flexible-dates tab is removed; only the
            specific-dates range calendar remains. */}
        <div className="sticky top-0 z-10 bg-[#0c162a] px-5 pt-3 sm:pt-5 pb-3 border-b border-white/10">
          <div className="sm:hidden mx-auto mb-3 h-1 w-10 rounded-full bg-white/25" />
          <div className="flex items-center justify-between gap-3">
            <div className="inline-flex gap-1 p-1 rounded-xl bg-surface-container/40 border border-white/10">
              <span className="px-4 py-1.5 rounded-lg text-xs font-bold uppercase tracking-wider bg-primary text-on-primary">
                Specific dates
              </span>
            </div>
            <button
              onClick={onClose}
              aria-label="Close"
              className="shrink-0 inline-flex items-center justify-center w-9 h-9 rounded-full text-on-surface-variant hover:text-on-surface hover:bg-white/10 transition-colors"
            >
              <span className="material-symbols-outlined text-xl">close</span>
            </button>
          </div>
        </div>

        <div className="p-5">
          {/* FLEX: phase 2 — only the specific-dates range calendar renders. */}
          <div className="flex justify-center">
            <DayPicker
              mode="range"
              selected={selectedRange}
              onSelect={handleRangeSelect}
              disabled={[{ before: today }, { after: maxDate }]}
              numberOfMonths={1}
              style={RDP_THEME}
              className="text-on-surface text-sm"
            />
          </div>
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
    </div>,
    document.body,
  );
}
