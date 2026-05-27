"use client";

const MONTHS = [
  "Jan", "Feb", "Mar", "Apr", "May", "Jun",
  "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
];

interface WindProfileChartProps {
  kiteableHoursByMonth: number[];
  highlightMonthIdx?: number;
  className?: string;
}

function tierClass(hours: number): string {
  if (hours >= 4) return "bg-primary";
  if (hours >= 2) return "bg-primary/40";
  return "bg-primary/15";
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
  highlightMonthIdx,
  className = "",
}: WindProfileChartProps) {
  if (!kiteableHoursByMonth || kiteableHoursByMonth.length !== 12) {
    return null;
  }

  const max = Math.max(1, ...kiteableHoursByMonth);
  const peakIdx = findPeakMonthIdx(kiteableHoursByMonth);

  return (
    <div className={className}>
      <div className="flex items-end justify-between gap-1.5 h-40 px-1">
        {kiteableHoursByMonth.map((hours, i) => {
          const heightPct = Math.max(3, (hours / max) * 100);
          const isHighlight = i === highlightMonthIdx;
          const isPeak = i === peakIdx;
          return (
            <div key={i} className="flex-1 flex flex-col items-stretch h-full">
              <div className="h-5 flex items-end justify-center">
                {isPeak && (
                  <span className="text-[9px] uppercase tracking-widest font-bold text-primary px-1.5 py-0.5 rounded bg-primary/10 border border-primary/30 leading-none">
                    Peak
                  </span>
                )}
              </div>
              <div className="flex-1 flex items-end">
                <div
                  className={`w-full rounded-t-sm transition-colors ${tierClass(hours)} ${
                    isHighlight ? "ring-2 ring-primary ring-offset-2 ring-offset-surface" : ""
                  }`}
                  style={{ height: `${heightPct}%` }}
                  title={`${MONTHS[i]}: ${hours.toFixed(1)}h/day avg`}
                  aria-label={`${MONTHS[i]}: ${hours.toFixed(1)} kiteable hours per day`}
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
        Based on 5-year wind data (Open-Meteo). Wind ≥ 15 kts.
      </p>
    </div>
  );
}
