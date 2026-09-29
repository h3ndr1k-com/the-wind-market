"use client";

import { useEffect, useId, useRef, useState } from "react";
import { Airport, getAirportByIata, searchAirports } from "@/lib/airports";

interface Props {
  value: string;                            // current IATA, e.g. "YUL"
  onChange: (iata: string) => void;         // fires when user picks a suggestion or clears
  placeholder?: string;
  className?: string;                        // applied to the input element
  autoFocus?: boolean;
  onFocus?: () => void;
}

// City/airport autocomplete. The user types a city, country, airport name, or
// IATA code; we suggest matches and only commit to onChange when they pick
// one (click or Enter on a highlighted item). This avoids the per-keystroke
// router.push thrash that the old raw-IATA input caused.
//
// Internal state is the user's free-typed query. The committed value is the
// IATA passed back via onChange. When `value` changes externally (e.g. the
// profile default loads), we sync the query to the airport's display label.
export function AirportAutocomplete({
  value,
  onChange,
  placeholder = "City or airport",
  className = "",
  autoFocus = false,
  onFocus,
}: Props) {
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [highlight, setHighlight] = useState(0);
  const containerRef = useRef<HTMLDivElement>(null);
  const listboxId = useId();

  // Sync the visible text with the committed IATA when the value changes
  // externally (URL load, profile default, parent reset). Skip when the user
  // is mid-typing — `open` true means they're driving the input themselves.
  useEffect(() => {
    if (open) return;
    const a = getAirportByIata(value);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- Canonical "sync external prop into derived display label" pattern. The committed `value` is an IATA but the input shows a friendly label, so we must mirror the prop change into local state when the input isn't being driven by the user.
    setQuery(a ? formatLabel(a) : value ?? "");
  }, [value, open]);

  // Close the dropdown when clicking outside.
  useEffect(() => {
    if (!open) return;
    const handler = (e: MouseEvent) => {
      if (!containerRef.current?.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, [open]);

  // Compute suggestions regardless of dropdown open state so the Enter key
  // and the Go button can resolve a query even if the dropdown happened to
  // be closed (e.g., user typed, then alt-tabbed, came back, pressed Enter).
  const suggestions = query.trim() ? searchAirports(query, 8) : [];
  const visibleSuggestions = open ? suggestions : [];

  // Show the "Go" affordance when the user has typed something that isn't
  // already the committed value — i.e., an uncommitted edit. Hides when the
  // input matches what's been committed (no work to do).
  const committedLabel = (() => {
    const a = getAirportByIata(value);
    return a ? formatLabel(a) : value ?? "";
  })();
  const hasPendingEdit = query.trim().length > 0 && query !== committedLabel;
  const canGo = hasPendingEdit && suggestions.length > 0;

  const commit = (a: Airport) => {
    onChange(a.iata);
    setQuery(formatLabel(a));
    setOpen(false);
  };

  const commitBest = () => {
    if (suggestions.length === 0) return;
    commit(suggestions[0]);
  };

  const clear = () => {
    onChange("");
    setQuery("");
    setOpen(false);
  };

  return (
    <div ref={containerRef} className="relative w-full">
      <input
        type="text"
        value={query}
        onChange={(e) => {
          const next = e.target.value;
          setQuery(next);
          setOpen(true);
          setHighlight(0);
          // Backspacing the visible label all the way to empty should also
          // clear the committed IATA — otherwise the parent still thinks
          // an airport is selected while the input shows nothing.
          if (next === "" && value) onChange("");
        }}
        onFocus={(e) => {
          onFocus?.();
          setOpen(true);
          // When focusing on a committed airport, select all so the next
          // keystroke replaces the label rather than appending to it.
          if (value) e.currentTarget.select();
        }}
        onKeyDown={(e) => {
          // Enter always commits the top suggestion (or highlighted one if
          // the dropdown is open). Works even when the dropdown happens to
          // be closed — typing "YYZ" then pressing Enter should always
          // resolve, no matter what.
          if (e.key === "Enter") {
            e.preventDefault();
            if (suggestions.length > 0) {
              commit(open ? suggestions[highlight] : suggestions[0]);
            }
            return;
          }
          if (!open || visibleSuggestions.length === 0) return;
          if (e.key === "ArrowDown") {
            e.preventDefault();
            setHighlight((h) => Math.min(h + 1, visibleSuggestions.length - 1));
          } else if (e.key === "ArrowUp") {
            e.preventDefault();
            setHighlight((h) => Math.max(h - 1, 0));
          } else if (e.key === "Escape") {
            setOpen(false);
          }
        }}
        placeholder={placeholder}
        autoFocus={autoFocus}
        autoComplete="off"
        spellCheck={false}
        role="combobox"
        aria-expanded={open}
        aria-autocomplete="list"
        aria-controls={listboxId}
        // pr-24 reserves room for both the Go button (right-11) and the
        // 36px Clear X (right-1) so neither overlaps a long city name like
        // "Christchurch · New Zealand".
        className={`focus-visible:outline-none ${className} pr-24`}
      />
      {/* Go button — visible only when there's a pending uncommitted edit
          that resolves to at least one airport. Click commits the top
          suggestion. Solves the "I typed YYZ but nothing happened" UX gap
          where users didn't know they had to press Enter or click a
          dropdown row. */}
      {canGo && (
        <button
          type="button"
          onMouseDown={(e) => {
            e.preventDefault();
            commitBest();
          }}
          className="absolute right-11 top-1/2 -translate-y-1/2 inline-flex items-center gap-1 px-3 min-h-[32px] rounded-md bg-primary text-on-primary text-[11px] font-bold uppercase tracking-wider hover:bg-tertiary active:scale-95 transition-all"
          aria-label={`Use ${suggestions[0]?.iata}`}
          title={`Use ${suggestions[0]?.iata} — ${suggestions[0]?.city}`}
        >
          Go
          <span className="material-symbols-outlined text-[14px] leading-none">
            arrow_forward
          </span>
        </button>
      )}
      {(value || query) && (
        <button
          type="button"
          onMouseDown={(e) => {
            // mousedown beats input blur — the click commits even when the
            // dropdown is open and the input is about to lose focus.
            e.preventDefault();
            clear();
          }}
          className="absolute right-1 top-1/2 -translate-y-1/2 inline-flex items-center justify-center w-9 h-9 text-on-surface-variant/60 hover:text-error hover:bg-surface-container-highest rounded-full transition-colors"
          aria-label="Clear airport"
          title="Clear and choose again"
        >
          <span className="material-symbols-outlined text-[20px]">close</span>
        </button>
      )}

      {open && visibleSuggestions.length > 0 && (
        <ul
          id={listboxId}
          role="listbox"
          className="absolute left-0 right-0 top-full mt-1 z-30 bg-surface-container-high border border-outline-variant/30 rounded-xl shadow-2xl shadow-black/20 overflow-hidden max-h-72 overflow-y-auto"
        >
          {visibleSuggestions.map((a, i) => (
            <li
              key={a.iata}
              role="option"
              aria-selected={i === highlight}
              onMouseDown={(e) => {
                // mousedown fires before the input's blur, so the click goes
                // through even when the input is about to lose focus.
                e.preventDefault();
                commit(a);
              }}
              onMouseEnter={() => setHighlight(i)}
              className={`px-3 py-2 cursor-pointer transition-colors ${
                i === highlight
                  ? "bg-primary/15 text-primary"
                  : "text-on-surface hover:bg-surface-container-highest"
              }`}
            >
              <div className="flex items-baseline gap-2">
                <span className="font-bold text-sm tracking-widest w-12">
                  {a.iata}
                </span>
                <span className="text-sm truncate">{a.city}</span>
                <span className="text-[11px] text-on-surface-variant/70 truncate">
                  {a.country} · {a.name}
                </span>
              </div>
            </li>
          ))}
        </ul>
      )}

      {open && query.trim() && suggestions.length === 0 && (
        <div className="absolute left-0 right-0 top-full mt-1 z-30 bg-surface-container-high border border-outline-variant/30 rounded-xl px-3 py-2 text-xs text-on-surface-variant/70">
          No matches. Type a city name or 3-letter airport code.
        </div>
      )}
    </div>
  );
}

function formatLabel(a: Airport): string {
  return `${a.iata} · ${a.city}`;
}
