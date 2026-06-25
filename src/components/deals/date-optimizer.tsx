"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import type { KiteSpot, FlightPrice } from "@/types";
import {
  enumerateWeeklyWindowsForSpot,
  type WeeklyWindow,
} from "@/lib/scoring";
import { FlightPriceChip } from "@/components/ui/flight-price-chip";

interface DateOptimizerProps {
  spot: KiteSpot;
  tripLenDays: number;
  origin: string;            // IATA, e.g. "YUL"
  currency: string;          // ISO 4217, e.g. "EUR"
  // When set, only windows whose departure month index matches are returned.
  // Used by the destination page's "Best Windows in [Month]" panel.
  allowedMonthIdx?: number;
}

const HORIZON_DAYS = 180;
const TOP_N = 21;
const FETCH_DELAY_MS = 150;
const DAYLIGHT_KITE_HOURS = 10;
// Daily scan: any weekday is a candidate departure (not just Saturdays) so the
// cheapest day to fly surfaces. Low floor so near-term in-month days show too.
const DAILY_STEP = 1;
const CANDIDATE_FLOOR = 2;

type PriceState =
  | { status: "loading" }
  | { status: "price"; price: FlightPrice }
  | { status: "unavailable" };

function shortDate(iso: string): string {
  const d = new Date(iso + "T00:00:00");
  return d.toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

function priceNum(state: PriceState | undefined): number | null {
  if (!state || state.status !== "price") return null;
  const n = parseFloat(state.price.amount);
  return Number.isFinite(n) && n > 0 ? n : null;
}

function WindBarMini({ hours }: { hours: number }) {
  const pct = Math.max(3, Math.min(100, (hours / DAYLIGHT_KITE_HOURS) * 100));
  return (
    <div className="flex-1 h-1.5 bg-surface-container-high rounded-full overflow-hidden min-w-[40px]">
      <div
        className="h-full bg-primary rounded-full"
        style={{ width: `${pct}%` }}
      />
    </div>
  );
}

function MetricBadge({
  label,
  tone,
}: {
  label: string;
  tone: "value" | "wind" | "cheap";
}) {
  const cls =
    tone === "value"
      ? "bg-primary/15 text-primary border-primary/40"
      : tone === "wind"
      ? "bg-tertiary/15 text-tertiary border-tertiary/40"
      : "bg-emerald-500/15 text-emerald-500 border-emerald-500/40";
  return (
    <span
      className={`text-[9px] uppercase tracking-widest font-bold px-1.5 py-0.5 rounded border ${cls} whitespace-nowrap`}
    >
      {label}
    </span>
  );
}

export function DateOptimizer({
  spot,
  tripLenDays,
  origin,
  currency,
  allowedMonthIdx,
}: DateOptimizerProps) {
  // Candidate departure DAYS (every weekday) by climatology. Recomputed only
  // when the spot, trip length, or month restriction changes — origin/currency
  // only affect pricing, not which days qualify.
  const windows = useMemo(() => {
    const filter =
      allowedMonthIdx != null ? new Set([allowedMonthIdx]) : undefined;
    return enumerateWeeklyWindowsForSpot(
      spot,
      HORIZON_DAYS,
      tripLenDays,
      1,
      filter,
      CANDIDATE_FLOOR,
      DAILY_STEP,
    ).slice(0, TOP_N);
  }, [spot, tripLenDays, allowedMonthIdx]);

  // Resolved prices keyed by `origin|currency|departISO`. Composite key means
  // changing origin or currency auto-invalidates the displayed prices (the
  // lookup defaults to "loading") without needing an explicit reset inside
  // the effect — which would trip react-hooks/set-state-in-effect.
  const [priceUpdates, setPriceUpdates] = useState<Map<string, PriceState>>(
    () => new Map(),
  );

  const cacheKey = (departISO: string) =>
    `${origin.toUpperCase()}|${spot.nearestAirport.toUpperCase()}|${currency}|${departISO}`;

  // Sequential fetch with 150ms spacing. The Duffel-backed /api/flights/price
  // endpoint has IP-based rate limiting; parallelizing 10 calls would burn
  // through the budget fast. Sequential also makes the UI feel actively
  // searching ("rows resolving top-to-bottom") rather than blink-loaded.
  useEffect(() => {
    let cancelled = false;

    (async () => {
      for (const w of windows) {
        if (cancelled) return;
        const key = `${origin.toUpperCase()}|${spot.nearestAirport.toUpperCase()}|${currency}|${w.departISO}`;
        try {
          const url = new URL("/api/flights/price", window.location.origin);
          url.searchParams.set("origin", origin.toUpperCase());
          url.searchParams.set("destination", spot.nearestAirport.toUpperCase());
          url.searchParams.set("depart", w.departISO);
          url.searchParams.set("return", w.returnISO);
          url.searchParams.set("currency", currency);

          const res = await fetch(url.toString());
          if (cancelled) return;
          const json = await res.json().catch(() => ({}));

          setPriceUpdates((prev) => {
            const next = new Map(prev);
            if (!res.ok || json.amount == null) {
              next.set(key, { status: "unavailable" });
            } else {
              next.set(key, {
                status: "price",
                price: {
                  amount: String(json.amount),
                  currency: json.currency,
                  isRoundTrip: true,
                  deepLinkUrl: json.deepLinkUrl ?? "",
                  flightOfferId: json.flightOfferId ?? "",
                  lastTicketingDate: json.lastTicketingDate ?? null,
                  isSplit: json.isSplit,
                  isMock: json.reason === "mock",
                },
              });
            }
            return next;
          });
        } catch {
          if (cancelled) return;
          setPriceUpdates((prev) =>
            new Map(prev).set(key, { status: "unavailable" }),
          );
        }
        await new Promise((r) => setTimeout(r, FETCH_DELAY_MS));
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [windows, origin, spot.nearestAirport, currency]);

  // Derived view: each window lookup defaults to "loading" until the key
  // (origin|destination|currency|depart) lands in priceUpdates.
  const prices = useMemo(() => {
    const m = new Map<string, PriceState>();
    for (const w of windows) {
      m.set(w.departISO, priceUpdates.get(cacheKey(w.departISO)) ?? { status: "loading" });
    }
    return m;
    // cacheKey is a stable function of [origin, spot.nearestAirport, currency]
    // which are already in the dep list via windows / explicit entries.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [windows, priceUpdates, origin, spot.nearestAirport, currency]);

  // Sort: priced rows first (by valueScore desc), then unavailable, then
  // still-loading. priceless rows pinned to the bottom keeps the eye on the
  // resolved results and the "still searching" feeling at the bottom.
  const sortedWindows = useMemo(() => {
    return [...windows].sort((a, b) => {
      const pa = priceNum(prices.get(a.departISO));
      const pb = priceNum(prices.get(b.departISO));
      if (pa != null && pb != null) {
        return b.hoursPerDay / pb - a.hoursPerDay / pa;
      }
      if (pa != null) return -1;
      if (pb != null) return 1;
      return b.hoursPerDay - a.hoursPerDay;
    });
  }, [windows, prices]);

  // Badges computed only over priced rows. Best Value = highest hours/$.
  // Best Wind = absolute peak climatology among the candidates. Cheapest =
  // lowest priced flight. A single row can earn all three.
  const { bestValueKey, bestWindKey, cheapestKey } = useMemo(() => {
    let bestValueKey: string | null = null;
    let bestValue = -Infinity;
    let bestWindKey: string | null = null;
    let bestWind = -Infinity;
    let cheapestKey: string | null = null;
    let cheapest = Infinity;
    for (const w of windows) {
      const p = priceNum(prices.get(w.departISO));
      if (p == null) continue;
      const val = w.hoursPerDay / p;
      if (val > bestValue) {
        bestValue = val;
        bestValueKey = w.departISO;
      }
      if (w.hoursPerDay > bestWind) {
        bestWind = w.hoursPerDay;
        bestWindKey = w.departISO;
      }
      if (p < cheapest) {
        cheapest = p;
        cheapestKey = w.departISO;
      }
    }
    return { bestValueKey, bestWindKey, cheapestKey };
  }, [windows, prices]);

  if (windows.length === 0) {
    return (
      <div className="text-sm text-on-surface-variant py-6 text-center">
        No qualifying date windows for this spot in the next 6 months.
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-2">
      {sortedWindows.map((w) => (
        <OptimizerRow
          key={w.departISO}
          window={w}
          state={prices.get(w.departISO) ?? { status: "loading" }}
          spotId={spot.id}
          isBestValue={w.departISO === bestValueKey}
          isBestWind={w.departISO === bestWindKey}
          isCheapest={w.departISO === cheapestKey}
        />
      ))}
    </div>
  );
}

interface OptimizerRowProps {
  window: WeeklyWindow;
  state: PriceState;
  spotId: string;
  isBestValue: boolean;
  isBestWind: boolean;
  isCheapest: boolean;
}

function OptimizerRow({
  window: w,
  state,
  spotId,
  isBestValue,
  isBestWind,
  isCheapest,
}: OptimizerRowProps) {
  const selectHref = `/deals?dest_type=spot&dest=${encodeURIComponent(spotId)}&depart=${w.departISO}&return=${w.returnISO}`;
  return (
    <div className="flex flex-wrap sm:flex-nowrap items-center gap-3 p-3 rounded-xl bg-surface-container-low border border-outline-variant/20">
      {/* Dates + month */}
      <div className="min-w-[120px]">
        <div className="text-sm font-bold text-on-surface tabular-nums">
          {shortDate(w.departISO)} – {shortDate(w.returnISO)}
        </div>
        <div className="text-[10px] uppercase tracking-widest text-on-surface-variant">
          {w.monthName}
        </div>
      </div>

      {/* Wind bar + hours/day */}
      <div className="flex-1 flex items-center gap-2 min-w-[140px]">
        <WindBarMini hours={w.hoursPerDay} />
        <span className="text-xs font-medium text-on-surface-variant tabular-nums whitespace-nowrap">
          {w.hoursPerDay.toFixed(1)}h/day
        </span>
      </div>

      {/* Badges (zero or more) */}
      <div className="flex gap-1 flex-wrap justify-end">
        {isBestValue && <MetricBadge label="Best Value" tone="value" />}
        {isBestWind && <MetricBadge label="Best Wind" tone="wind" />}
        {isCheapest && <MetricBadge label="Cheapest" tone="cheap" />}
      </div>

      {/* Price chip */}
      <div className="min-w-[110px] flex justify-end">
        <FlightPriceChip
          status={state.status}
          price={state.status === "price" ? state.price : null}
          noLink
        />
      </div>

      {/* Select CTA — commits to these dates and exits flex mode. */}
      <Link
        href={selectHref}
        className="px-3 py-1.5 rounded-lg bg-primary/10 border border-primary/30 text-primary text-[11px] font-bold tracking-widest uppercase hover:bg-primary/20 transition-colors whitespace-nowrap"
      >
        Select
      </Link>
    </div>
  );
}
