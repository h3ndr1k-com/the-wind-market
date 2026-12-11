"use client";

import { KITING_DAY_HOURS } from "@/lib/climatology-pct";

export { KITING_DAY_HOURS };

const MONTHS = [
  "Jan", "Feb", "Mar", "Apr", "May", "Jun",
  "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
];

interface WindProfileChartProps {
  kiteableHoursByMonth: number[];
  // Avg daytime wind (kts) per month — used only for the hover tooltip.
  meanWindKtsByMonth?: number[];
  /** Calendar month (0–11) for the light-blue "now" state. Defaults to today. */
  currentMonthIdx?: number;
  /** Flexible-search / ?month= travel month — ring outline on the bar. */
  searchMonthIdx?: number | null;
  className?: string;
  /** Shown under the caption, e.g. why this spot's wind is not modelled. */
  note?: string | null;
}

/**
 * Scale denominator shared by labels and bar height.
 * Valid climatology tops out at 10 h/day; legacy/inflated cells can exceed
 * that — using max(series, 10) keeps both encodings on one 0–100 scale.
 */
export function kiteablePctDenominator(seriesMax: number): number {
  return Math.max(KITING_DAY_HOURS, seriesMax);
}

/** Monthly rideable % (0–100). Labels and bar height must use the same value. */
export function kiteablePct(hours: number, denominator: number): number {
  if (!Number.isFinite(hours) || hours <= 0 || denominator <= 0) return 0;
  return Math.min(100, Math.round((hours / denominator) * 100));
}

/** Bar height on the same 0–100 scale as kiteablePct; min 3% when > 0 for visibility. */
export function kiteableBarHeightPct(hours: number, denominator: number): number {
  const pct = kiteablePct(hours, denominator);
  return pct > 0 ? Math.max(3, pct) : 0;
}

export function WindProfileChart({
  kiteableHoursByMonth,
  meanWindKtsByMonth,
  currentMonthIdx = new Date().getMonth(),
  searchMonthIdx = null,
  className = "",
  note = null,
}: WindProfileChartProps) {
  if (!kiteableHoursByMonth || kiteableHoursByMonth.length !== 12) {
    return null;
  }

  const pctDenominator = kiteablePctDenominator(
    Math.max(0, ...kiteableHoursByMonth),
  );
  const hasMean =
    Array.isArray(meanWindKtsByMonth) && meanWindKtsByMonth.length === 12;

  return (
    <div className={className}>
      <div className="grid grid-cols-12 gap-1.5 h-44 px-1">
        {kiteableHoursByMonth.map((hours, i) => {
          const pct = kiteablePct(hours, pctDenominator);
          const heightPct = kiteableBarHeightPct(hours, pctDenominator);
          const isCurrent = i === currentMonthIdx;
          const isSearch = searchMonthIdx != null && i === searchMonthIdx;
          return (
            <div
              key={i}
              className="flex min-w-0 flex-col h-full"
            >
              <div className="h-5 flex shrink-0 items-end justify-center">
                <span
                  className={`text-[9px] font-bold tabular-nums leading-none ${
                    isCurrent
                      ? "text-primary"
                      : pct > 0
                        ? "text-on-surface-variant/70"
                        : "text-on-surface-variant/25"
                  }`}
                >
                  {pct}%
                </span>
              </div>
              <div className="flex min-h-0 flex-1 items-end">
                <div
                  className={`w-full rounded-t-sm transition-colors ${
                    isCurrent ? "bg-primary" : "bg-primary/30"
                  } ${
                    isSearch ? "ring-2 ring-inset ring-primary" : ""
                  }`}
                  style={{ height: `${heightPct}%` }}
                  title={`${MONTHS[i]}: ${pct}% of a kiting day rideable · ${hours.toFixed(1)}h/day avg${
                    hasMean ? ` · ${Math.round(meanWindKtsByMonth![i])} kts daytime mean` : ""
                  }`}
                  aria-label={`${MONTHS[i]}: ${pct} percent kiteable, ${hours.toFixed(1)} kiteable hours per day`}
                />
              </div>
              <span
                className={`mt-2 shrink-0 text-center text-[10px] font-bold tracking-wider ${
                  isCurrent || isSearch
                    ? "text-primary"
                    : "text-on-surface-variant/70"
                }`}
              >
                {MONTHS[i]}
              </span>
            </div>
          );
        })}
      </div>
      <p className="text-xs text-on-surface-variant mt-3 px-1">
        % of a kiting day with rideable wind (≥ 12 kts), by month. Based on
        8 years (2017–2024) of Open-Meteo data.
      </p>
      {note && (
        <p data-wind-not-modelled className="text-xs font-semibold text-on-surface mt-2 px-1">
          {note}
        </p>
      )}
    </div>
  );
}
