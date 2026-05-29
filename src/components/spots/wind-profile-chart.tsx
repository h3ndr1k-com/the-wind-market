"use client";

const MONTHS = [
  "Jan", "Feb", "Mar", "Apr", "May", "Jun",
  "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
];

// Daylight kiting window (hours) used as the denominator for the per-month
// "% kiteable" readout. kiteableHoursByMonth is avg kiteable hours/day; a
// 24h denominator would understate (nobody kites overnight), so we express
// it as a share of a rideable day. Tune if the climatology source changes.
const KITING_DAY_HOURS = 12;

interface WindProfileChartProps {
  kiteableHoursByMonth: number[];
  // Avg daytime wind (kts) per month — used only for the hover tooltip.
  // NOT used for bar color: the monthly daytime mean sits at ~5–9 kt for
  // nearly every spot (it averages in the calm hours), so on the shared
  // wind palette it would paint every month pale-blue and tell you nothing
  // about which months actually fire. The meaningful monthly signal — how
  // often it's rideable — is the % below + the bar height.
  meanWindKtsByMonth?: number[];
  highlightMonthIdx?: number;
  className?: string;
}

function kiteablePct(hours: number): number {
  return Math.min(100, Math.round((hours / KITING_DAY_HOURS) * 100));
}

// First index of the absolute maximum. Returns null when the chart shouldn't
// show a peak chip — no data, length mismatch, or all months are zero.
// First-match means ties resolve to the earlier month, matching how people
// say "peak in June–July" (they name the onset, not the tail).
function findPeakMonthIdx(values: number[]): number | null {
  if (values.length !== 12) return null;
  const max = Math.max(...values);
  if (max <= 0) return null;
  return values.indexOf(max);
}

export function WindProfileChart({
  kiteableHoursByMonth,
  meanWindKtsByMonth,
  highlightMonthIdx,
  className = "",
}: WindProfileChartProps) {
  if (!kiteableHoursByMonth || kiteableHoursByMonth.length !== 12) {
    return null;
  }

  const max = Math.max(1, ...kiteableHoursByMonth);
  const peakIdx = findPeakMonthIdx(kiteableHoursByMonth);
  const hasMean =
    Array.isArray(meanWindKtsByMonth) && meanWindKtsByMonth.length === 12;

  return (
    <div className={className}>
      <div className="flex items-end justify-between gap-1.5 h-44 px-1">
        {kiteableHoursByMonth.map((hours, i) => {
          const heightPct = Math.max(3, (hours / max) * 100);
          const pct = kiteablePct(hours);
          const isHighlight = i === highlightMonthIdx;
          const isPeak = i === peakIdx;
          return (
            <div key={i} className="flex-1 flex flex-col items-stretch h-full">
              <div className="h-5 flex items-end justify-center">
                <span
                  className={`text-[9px] font-bold tabular-nums leading-none ${
                    isPeak
                      ? "text-primary"
                      : pct > 0
                        ? "text-on-surface-variant/70"
                        : "text-on-surface-variant/25"
                  }`}
                >
                  {pct}%
                </span>
              </div>
              <div className="flex-1 flex items-end">
                <div
                  className={`w-full rounded-t-sm transition-colors ${
                    isPeak ? "bg-primary" : "bg-primary/30"
                  } ${
                    isHighlight ? "ring-2 ring-primary ring-offset-2 ring-offset-surface" : ""
                  }`}
                  style={{ height: `${heightPct}%` }}
                  title={`${MONTHS[i]}: ${pct}% of a kiting day rideable · ${hours.toFixed(1)}h/day avg${
                    hasMean ? ` · ${Math.round(meanWindKtsByMonth![i])} kts daytime mean` : ""
                  }`}
                  aria-label={`${MONTHS[i]}: ${pct} percent kiteable, ${hours.toFixed(1)} kiteable hours per day`}
                />
              </div>
            </div>
          );
        })}
      </div>
      <div className="flex justify-between gap-1.5 px-1 mt-2">
        {MONTHS.map((m, i) => (
          <span
            key={m}
            className={`flex-1 text-center text-[10px] font-bold tracking-wider ${
              i === highlightMonthIdx
                ? "text-primary"
                : "text-on-surface-variant/70"
            }`}
          >
            {m}
          </span>
        ))}
      </div>
      <p className="text-xs text-on-surface-variant mt-3">
        % of a kiting day with rideable wind (≥ 15 kts), by month. Based on
        5-year data (Open-Meteo).
      </p>
    </div>
  );
}
