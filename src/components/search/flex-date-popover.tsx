"use client";

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from "react";

// Client-only components still SSR, so use useLayoutEffect only in the
// browser to avoid the Next.js SSR warning while painting synchronously.
const useIsomorphicLayoutEffect =
  typeof window !== "undefined" ? useLayoutEffect : useEffect;
import { createPortal } from "react-dom";
import { DayPicker, type DateRange } from "react-day-picker";
import "react-day-picker/style.css";
import { addDays, addMonths, format, parseISO, startOfMonth } from "date-fns";
import { SearchFilters } from "@/types";
import { FLEX_DATES_ENABLED } from "@/lib/feature-flags";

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

// Skyscanner-style date popover: specific-dates range calendar OR a flexible
// single-month pick. Keeps the search bar uncluttered; the bar shows only a
// summary and opens this.
//
// FLEX is single-month by design: the deal engine prices ≤3 weekly (Saturday)
// windows per destination inside the chosen month from the warmed L2 cache
// (see flexCandidateWindows + warm-windows.ts). One month keeps the priced
// set identical to the warmed set; multi-month was the combinatorial blow-up
// that broke real pricing and got FLEX cut in the first place.

interface FlexDatePopoverProps {
  filters: SearchFilters;
  onChange: (patch: Partial<SearchFilters>) => void;
  onClose: () => void;
}

interface DateDraft {
  dateMode: SearchFilters["dateMode"];
  departDate: string;
  returnDate: string;
  flexMonths: number[];
  tripLength: number | null;
}

// The popover edits a local draft and only writes to the search bar on Done.
// Writing through on every day click re-rendered the whole SearchWindow
// (including ~450 spot <option>s) and persisted to localStorage per click.
export function FlexDatePopover({ filters, onChange, onClose }: FlexDatePopoverProps) {
  const cardRef = useRef<HTMLDivElement>(null);
  const [tab, setTab] = useState<"specific" | "flex">(
    FLEX_DATES_ENABLED && filters.dateMode === "flex" ? "flex" : "specific",
  );
  const [draft, setDraft] = useState<DateDraft>(() => ({
    dateMode: filters.dateMode,
    departDate: filters.departDate,
    returnDate: filters.returnDate,
    flexMonths: [...filters.flexMonths],
    tripLength: filters.tripLength,
  }));
  const commit = useCallback(() => {
    onChange(draft);
    onClose();
  }, [draft, onChange, onClose]);
  // Portal target (document.body) only exists client-side. Use a layout
  // effect so the popover paints synchronously on mount instead of flashing
  // a blank first frame. A short opacity transition smooths the appear.
  const [mounted, setMounted] = useState(false);
  const [visible, setVisible] = useState(false);
  useIsomorphicLayoutEffect(() => {
    setMounted(true);
    const raf = requestAnimationFrame(() => setVisible(true));
    return () => cancelAnimationFrame(raf);
  }, []);

  // Backdrop click and Escape commit the current draft so a user does not
  // lose a date they just picked. The explicit X button still cancels.
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") commit();
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [commit]);

  const today = useMemo(() => {
    const d = new Date();
    d.setHours(0, 0, 0, 0);
    return d;
  }, []);
  const maxDate = useMemo(() => addDays(today, 365), [today]);
  const disabledDays = useMemo(
    () => [{ before: today }, { after: maxDate }],
    [today, maxDate],
  );

  // ─── Specific tab: range calendar ──────────────────────────────────────
  const selectedRange: DateRange | undefined = useMemo(
    () =>
      draft.departDate
        ? {
            from: parseISO(draft.departDate),
            to: draft.returnDate ? parseISO(draft.returnDate) : undefined,
          }
        : undefined,
    [draft.departDate, draft.returnDate],
  );

  const handleRangeSelect = useCallback((range: DateRange | undefined) => {
    setDraft((prev) => ({
      ...prev,
      dateMode: "fixed",
      departDate: range?.from ? format(range.from, "yyyy-MM-dd") : "",
      returnDate: range?.to ? format(range.to, "yyyy-MM-dd") : "",
      // Clear flex state so a later toggle is clean.
      flexMonths: [],
    }));
  }, []);

  // ─── Flexible tab: next-12-months grid, SINGLE select ────────────────────
  const months = useMemo(
    () =>
      Array.from({ length: 12 }, (_, i) => {
        const d = addMonths(startOfMonth(today), i);
        return { monthIdx: d.getMonth(), label: format(d, "MMM"), year: d.getFullYear() };
      }),
    [today],
  );

  const pickMonth = useCallback((monthIdx: number) => {
    // One month at a time: picking a new month replaces the previous; tapping
    // the active month clears back to "any". Clears fixed dates so the two
    // modes never fight over the URL. Trip length defaults to a week — the
    // search button used to sit dead until it was set (hidden requirement).
    setDraft((prev) => {
      const active = prev.flexMonths.includes(monthIdx);
      return {
        ...prev,
        dateMode: "flex",
        flexMonths: active ? [] : [monthIdx],
        tripLength: prev.tripLength ?? 7,
        departDate: "",
        returnDate: "",
      };
    });
  }, []);

  const pickTripLength = useCallback((days: number) => {
    setDraft((prev) => ({
      ...prev,
      dateMode: "flex",
      tripLength: days,
      departDate: "",
      returnDate: "",
    }));
  }, []);

  const TRIP_LENGTHS = [5, 7, 10, 14];

  if (!mounted) return null;

  return createPortal(
    <div
      className={`fixed inset-0 z-[300] flex items-end sm:items-center justify-center bg-black/60 p-0 sm:p-4 transition-opacity duration-200 ${visible ? "opacity-100" : "opacity-0"}`}
      onMouseDown={(e) => {
        if (cardRef.current && !cardRef.current.contains(e.target as Node)) commit();
      }}
    >
      <div
        ref={cardRef}
        role="dialog"
        aria-modal="true"
        aria-label="Choose dates"
        className="w-full sm:max-w-lg max-h-[88vh] overflow-y-auto bg-[#0c162a] border-2 border-white/20 rounded-t-2xl sm:rounded-2xl shadow-2xl"
      >
        {/* Header: mobile grab-handle + tab toggle + explicit close. The X is
            the always-reachable dismiss control; the footer's Done button sits
            at the screen bottom where it's easy to miss on a phone. */}
        <div className="sticky top-0 z-10 bg-[#0c162a] px-5 pt-3 sm:pt-5 pb-3 border-b border-white/10">
          <div className="sm:hidden mx-auto mb-3 h-1 w-10 rounded-full bg-white/25" />
          <div className="flex items-center justify-between gap-3">
            {/* Flexible tab is on hold (src/lib/feature-flags.ts). */}
            {FLEX_DATES_ENABLED ? (
            <div className="relative grid grid-cols-2 rounded-xl bg-surface-container/40 border border-white/10 overflow-hidden">
              {/* Sliding pill — animates between the two tabs instead of an
                  instant colour swap. */}
              <span
                aria-hidden
                className="absolute inset-y-0 left-0 w-1/2 rounded-xl bg-primary transition-transform duration-300 ease-out will-change-transform"
                style={{ transform: tab === "flex" ? "translateX(100%)" : "translateX(0)" }}
              />
              {([
                { id: "specific", label: "Specific dates" },
                { id: "flex", label: "Flexible" },
              ] as const).map((t) => (
                <button
                  key={t.id}
                  onClick={() => setTab(t.id)}
                  className={`relative z-10 px-4 py-2 rounded-xl text-xs font-bold uppercase tracking-wider transition-colors ${
                    tab === t.id
                      ? "text-on-primary"
                      : "text-on-surface/70 hover:text-on-surface"
                  }`}
                  aria-pressed={tab === t.id}
                >
                  {t.label}
                </button>
              ))}
            </div>
            ) : (
              <h2 className="text-xs font-bold uppercase tracking-wider text-on-surface">
                Travel dates
              </h2>
            )}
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
          {tab === "specific" ? (
            <div className="flex justify-center">
              <DayPicker
                mode="range"
                selected={selectedRange}
                onSelect={handleRangeSelect}
                disabled={disabledDays}
                numberOfMonths={1}
                fixedWeeks
                style={RDP_THEME}
                className="text-on-surface text-sm"
              />
            </div>
          ) : (
            <div>
              <label className="text-[10px] uppercase font-bold text-tertiary tracking-wider block mb-1">
                Month I&apos;m free — pick one
              </label>
              <p className="text-xs text-on-surface-variant mb-3">
                We&apos;ll rank spots by their wind history for that month and find
                the cheapest week to fly.
              </p>
              <div className="grid grid-cols-3 gap-2">
                {months.map(({ monthIdx, label, year }) => {
                  const active = draft.flexMonths.includes(monthIdx);
                  return (
                    <button
                      key={`${label}-${year}`}
                      onClick={() => pickMonth(monthIdx)}
                      aria-pressed={active}
                      className={`px-3 py-2.5 rounded-xl text-sm font-medium border transition-colors ${
                        active
                          ? "bg-primary text-on-primary border-primary"
                          : "bg-surface-container/40 text-on-surface border-white/10 hover:border-primary/40"
                      }`}
                    >
                      {label}
                      <span className={`block text-[10px] ${active ? "text-on-primary/80" : "text-on-surface-variant/60"}`}>
                        {year}
                      </span>
                    </button>
                  );
                })}
              </div>
              <div className="mt-4">
                <label className="text-[10px] uppercase font-bold text-tertiary tracking-wider block mb-2">
                  Trip length
                </label>
                <div className="flex gap-2">
                  {TRIP_LENGTHS.map((days) => {
                    const active = (draft.tripLength ?? 7) === days;
                    return (
                      <button
                        key={days}
                        onClick={() => pickTripLength(days)}
                        aria-pressed={active}
                        className={`flex-1 px-3 py-2 rounded-xl text-xs font-medium border transition-colors ${
                          active
                            ? "bg-primary text-on-primary border-primary"
                            : "bg-surface-container/40 text-on-surface border-white/10 hover:border-primary/40"
                        }`}
                      >
                        {days} days
                      </button>
                    );
                  })}
                </div>
              </div>
              <p className="mt-3 text-[11px] text-on-surface-variant/70">
                No month picked = any month — we&apos;ll surface each spot at its
                seasonal best within the next 6 months.
              </p>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="sticky bottom-0 bg-[#0c162a] px-5 py-4 border-t border-white/10 flex justify-end">
          <button
            onClick={commit}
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
