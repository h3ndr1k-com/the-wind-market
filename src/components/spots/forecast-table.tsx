"use client";

import { useMemo, useState } from "react";
import { HourlyWind } from "@/types";
import { recommendKiteSize } from "@/lib/scoring";
import { SportMode } from "@/components/providers/sport-mode-provider";
import { SPORT_CONFIG } from "@/lib/sport-config";
import { bracketForKiteSize } from "@/lib/wind-color";

// 3-hour intervals to display (matches Windy.app)
const INTERVALS = [0, 3, 6, 9, 12, 15, 18, 21];

interface DayColumn {
  date: string; // "2026-03-28"
  dayLabel: string; // "SA"
  dateLabel: string; // "28"
  isWeekend: boolean;
  hours: (HourlyWind | null)[]; // one per interval
}

function getWindSpeedColor(kts: number): string {
  if (kts < 10) return "rgba(100, 116, 139, 0.35)"; // slate
  if (kts < 15) return "rgba(56, 189, 248, 0.7)"; // sky blue
  if (kts < 20) return "rgba(6, 182, 212, 0.8)"; // cyan
  if (kts < 25) return "rgba(245, 158, 11, 0.85)"; // amber
  if (kts < 30) return "rgba(234, 88, 12, 0.9)"; // orange
  return "rgba(220, 38, 38, 0.95)"; // red
}

function getWindSpeedTextColor(kts: number): string {
  if (kts < 10) return "rgba(148, 163, 184, 0.9)";
  return "#fff";
}

function getGustColor(kts: number): string {
  if (kts < 10) return "rgba(100, 116, 139, 0.2)";
  if (kts < 15) return "rgba(56, 189, 248, 0.45)";
  if (kts < 20) return "rgba(6, 182, 212, 0.55)";
  if (kts < 25) return "rgba(245, 158, 11, 0.55)";
  if (kts < 30) return "rgba(234, 88, 12, 0.6)";
  return "rgba(220, 38, 38, 0.65)";
}

// Badge bg + text color for a kite size string. Color is locked to the
// kite's identity via bracketForKiteSize, so a "10m" badge always reads
// the same color regardless of the hour's actual wind speed.
// 10–15 (zinc-300) is the only bracket light enough to need dark text.
function getKiteSizeBadgeStyle(sizeStr: string): { bg: string; fg: string } {
  const bracket = bracketForKiteSize(sizeStr);
  if (!bracket) return { bg: "transparent", fg: "#fff" };
  const isLight = bracket.minKts === 10 && bracket.maxKts === 15;
  return { bg: bracket.hex, fg: isLight ? "#1f1f1f" : "#fff" };
}

// CSS vars defined in globals.css. Dark mode uses pastels (readable on the
// dark surface); light mode swaps in saturated dark variants so the gradient
// cold→hot cue still reads against a white surface.
function getTempColor(tempC: number): string {
  if (tempC <= 0) return "var(--temp-cold)";
  if (tempC <= 10) return "var(--temp-cool)";
  if (tempC <= 20) return "var(--temp-mild)";
  if (tempC <= 30) return "var(--temp-warm)";
  return "var(--temp-hot)";
}

function getPrecipColor(mm: number): string {
  if (mm <= 0) return "transparent";
  if (mm < 0.5) return "rgba(148, 163, 184, 0.3)";
  if (mm < 2) return "rgba(96, 165, 250, 0.4)";
  return "rgba(59, 130, 246, 0.5)";
}

// Moon phase calculation (Conway's method — accurate to ~1 day)
function getMoonPhase(dateStr: string): { emoji: string; label: string } {
  const d = new Date(dateStr + "T12:00:00Z");

  // Simplified lunation calculation
  const lp = 2551443; // lunar period in seconds
  const known = new Date(2000, 0, 6, 18, 14, 0).getTime() / 1000; // known new moon
  const target = d.getTime() / 1000;
  const phase = ((target - known) % lp) / lp;
  const normalised = phase < 0 ? phase + 1 : phase;
  const dayInCycle = normalised * 29.53;

  if (dayInCycle < 1.85) return { emoji: "\u{1F311}", label: "New" };
  if (dayInCycle < 5.53) return { emoji: "\u{1F312}", label: "Waxing Cr" };
  if (dayInCycle < 9.22) return { emoji: "\u{1F313}", label: "First Q" };
  if (dayInCycle < 12.91) return { emoji: "\u{1F314}", label: "Waxing Gib" };
  if (dayInCycle < 16.61) return { emoji: "\u{1F315}", label: "Full" };
  if (dayInCycle < 20.30) return { emoji: "\u{1F316}", label: "Waning Gib" };
  if (dayInCycle < 23.99) return { emoji: "\u{1F317}", label: "Last Q" };
  if (dayInCycle < 27.68) return { emoji: "\u{1F318}", label: "Waning Cr" };
  return { emoji: "\u{1F311}", label: "New" };
}

// Parse kite size to just the number for display
function kiteSizeNumber(sizeStr: string): string {
  const match = sizeStr.match(/(\d+)/);
  return match ? match[1] : "";
}

interface ForecastTableProps {
  hourly: HourlyWind[];
  sportMode?: SportMode;
}

export function ForecastTable({ hourly, sportMode = "kite" }: ForecastTableProps) {
  const [selectedCol, setSelectedCol] = useState<string | null>(null);

  const days = useMemo(() => {
    // Group hourly data by date
    const dayMap = new Map<string, HourlyWind[]>();
    for (const h of hourly) {
      const date = h.time.split("T")[0];
      if (!dayMap.has(date)) dayMap.set(date, []);
      dayMap.get(date)!.push(h);
    }

    const DAY_LABELS = ["SU", "MO", "TU", "WE", "TH", "FR", "SA"];

    const result: DayColumn[] = [];
    const sorted = Array.from(dayMap.entries()).sort(([a], [b]) => a.localeCompare(b));

    for (const [date, allHours] of sorted) {
      const d = new Date(date + "T12:00:00Z");
      const dayOfWeek = d.getUTCDay();

      // Map hours to 3h intervals
      const hourMap = new Map<number, HourlyWind>();
      for (const h of allHours) {
        const hour = parseInt(h.time.split("T")[1].split(":")[0], 10);
        hourMap.set(hour, h);
      }

      const hours = INTERVALS.map((interval) => hourMap.get(interval) ?? null);

      result.push({
        date,
        dayLabel: DAY_LABELS[dayOfWeek],
        dateLabel: d.getUTCDate().toString(),
        isWeekend: dayOfWeek === 0 || dayOfWeek === 6,
        hours,
      });
    }

    return result.slice(0, 14); // limit to 14 days
  }, [hourly]);

  if (days.length === 0) {
    return (
      <p className="text-on-surface-variant text-sm">No forecast data available.</p>
    );
  }

  const colId = (dayIdx: number, hourIdx: number) => `${dayIdx}-${hourIdx}`;

  return (
    <div className="w-full overflow-hidden rounded-xl border-2 border-white/20 bg-surface-container-low">
      {/* Single scroll container — day tabs + table scroll together so the
          date strip and the data columns stay aligned. Previously the tabs
          lived outside this scroller, which left the dates frozen in place
          while the data slid underneath them. */}
      <div className="overflow-x-auto no-scrollbar">
        {/* Single table for date row + interval row + body rows. Previously
            the date row was a separate flex div above the table; with the
            table using table-fixed + explicit cell widths the two were
            mathematically equal but visually off by a few pixels because
            HTML table cell rendering and flex item rendering account for
            borders + box model in subtly different ways. Putting them in
            one table makes the browser handle column alignment. */}
        <table className="w-max min-w-full border-separate border-spacing-0 table-fixed" role="table">
          <thead>
            {/* Date row — one cell per day, colSpan over 8 interval cols.
                Column widths come from the interval row below; this row
                inherits them via colspan. */}
            <tr>
              <th
                className="sticky left-0 z-20 bg-surface-container-low w-[100px] min-w-[100px] border-r border-b border-[color:var(--forecast-gridline)]"
                aria-hidden
              />
              {days.map((day) => (
                <th
                  key={day.date}
                  colSpan={day.hours.length}
                  className={`px-3 py-2 border-r border-b border-[color:var(--forecast-gridline)] ${
                    day.isWeekend ? "text-primary" : "text-on-surface-variant"
                  }`}
                >
                  <div className="flex flex-col items-center justify-center">
                    <span className="text-[10px] font-bold uppercase tracking-wider">
                      {day.dayLabel}
                    </span>
                    <span className="text-xs font-semibold">{day.dateLabel}</span>
                  </div>
                </th>
              ))}
            </tr>
            {/* Time row */}
            <tr>
              <th className="sticky left-0 z-20 bg-surface-container-low px-3 py-1.5 text-left text-xs text-on-surface uppercase tracking-wider font-bold whitespace-nowrap w-[100px] min-w-[100px] border-r border-b border-[color:var(--forecast-gridline)]">
                Interval
              </th>
              {days.map((day, dayIdx) =>
                day.hours.map((_, hourIdx) => (
                  <th
                    key={colId(dayIdx, hourIdx)}
                    className={`px-1 py-1.5 text-center text-xs font-mono font-semibold w-[44px] min-w-[44px] max-w-[44px] ${
                      "border-r border-b border-[color:var(--forecast-gridline)]"
                    } ${selectedCol === colId(dayIdx, hourIdx) ? "bg-primary/10" : (hourIdx % 2 === 0 ? "bg-[color:var(--forecast-stripe-even)]" : "bg-[color:var(--forecast-stripe-odd)]")}`}
                    onClick={() => setSelectedCol(selectedCol === colId(dayIdx, hourIdx) ? null : colId(dayIdx, hourIdx))}
                  >
                    <span className="text-on-surface font-semibold">
                      {String(INTERVALS[hourIdx]).padStart(2, "0")}
                    </span>
                  </th>
                ))
              )}
            </tr>
          </thead>
          <tbody>
            {/* Kite size row */}
            <tr>
              <td className="sticky left-0 z-20 bg-surface-container-low px-3 py-1.5 text-xs text-on-surface uppercase tracking-wider font-bold whitespace-nowrap border-r border-b border-[color:var(--forecast-gridline)]">
                Kite size
              </td>
              {days.map((day, dayIdx) =>
                day.hours.map((h, hourIdx) => {
                  const kts = h?.windSpeedKts ?? 0;
                  const minKts = SPORT_CONFIG[sportMode].minKts;
                  const sizeStr = h ? recommendKiteSize(kts, sportMode) : "";
                  const sizeNum = kiteSizeNumber(sizeStr);
                  const showBadge = kts >= minKts;
                  const { bg: badgeBg, fg: badgeFg } = getKiteSizeBadgeStyle(sizeStr);

                  return (
                    <td
                      key={colId(dayIdx, hourIdx)}
                      className={`px-0.5 py-1 text-center w-[44px] min-w-[44px] max-w-[44px] ${
                        "border-r border-b border-[color:var(--forecast-gridline)]"
                      } ${selectedCol === colId(dayIdx, hourIdx) ? "bg-primary/10" : (hourIdx % 2 === 0 ? "bg-[color:var(--forecast-stripe-even)]" : "bg-[color:var(--forecast-stripe-odd)]")}`}
                      onClick={() => setSelectedCol(selectedCol === colId(dayIdx, hourIdx) ? null : colId(dayIdx, hourIdx))}
                    >
                      {showBadge && sizeNum ? (
                        <span
                          className="inline-flex items-center justify-center rounded-md text-[11px] font-mono font-bold min-w-[28px] px-1 py-0.5"
                          style={{ backgroundColor: badgeBg, color: badgeFg }}
                          title={sizeStr}
                        >
                          {sizeNum}
                        </span>
                      ) : null}
                    </td>
                  );
                })
              )}
            </tr>

            {/* Wind direction row */}
            <tr>
              <td className="sticky left-0 z-20 bg-surface-container-low px-3 py-1.5 text-xs text-on-surface uppercase tracking-wider font-bold whitespace-nowrap border-r border-b border-[color:var(--forecast-gridline)]">
                Direction
              </td>
              {days.map((day, dayIdx) =>
                day.hours.map((h, hourIdx) => (
                  <td
                    key={colId(dayIdx, hourIdx)}
                    className={`px-0.5 py-1 text-center w-[44px] min-w-[44px] max-w-[44px] ${
                      "border-r border-b border-[color:var(--forecast-gridline)]"
                    } ${selectedCol === colId(dayIdx, hourIdx) ? "bg-primary/10" : (hourIdx % 2 === 0 ? "bg-[color:var(--forecast-stripe-even)]" : "bg-[color:var(--forecast-stripe-odd)]")}`}
                    onClick={() => setSelectedCol(selectedCol === colId(dayIdx, hourIdx) ? null : colId(dayIdx, hourIdx))}
                  >
                    {h ? (
                      <span
                        className="inline-block text-on-surface text-base font-bold"
                        style={{ transform: `rotate(${h.windDirectionDeg + 180}deg)` }}
                        title={`${h.windDirectionDeg}°`}
                      >
                        ↑
                      </span>
                    ) : null}
                  </td>
                ))
              )}
            </tr>

            {/* Wind speed row */}
            <tr>
              <td className="sticky left-0 z-20 bg-surface-container-low px-3 py-1.5 text-xs text-on-surface uppercase tracking-wider font-bold whitespace-nowrap border-r border-b border-[color:var(--forecast-gridline)]">
                Wind (kts)
              </td>
              {days.map((day, dayIdx) =>
                day.hours.map((h, hourIdx) => {
                  const kts = h?.windSpeedKts ?? 0;
                  return (
                    <td
                      key={colId(dayIdx, hourIdx)}
                      className={`px-0.5 py-1 text-center font-mono text-xs font-bold w-[44px] min-w-[44px] max-w-[44px] ${
                        "border-r border-b border-[color:var(--forecast-gridline)]"
                      } ${selectedCol === colId(dayIdx, hourIdx) ? "ring-1 ring-primary/30" : ""}`}
                      style={{
                        backgroundColor: h ? getWindSpeedColor(kts) : "transparent",
                        color: h ? getWindSpeedTextColor(kts) : "inherit",
                      }}
                      onClick={() => setSelectedCol(selectedCol === colId(dayIdx, hourIdx) ? null : colId(dayIdx, hourIdx))}
                    >
                      {h ? Math.round(kts) : ""}
                    </td>
                  );
                })
              )}
            </tr>

            {/* Gust row */}
            <tr>
              <td className="sticky left-0 z-20 bg-surface-container-low px-3 py-1.5 text-xs text-on-surface uppercase tracking-wider font-bold whitespace-nowrap border-r border-b border-[color:var(--forecast-gridline)]">
                Gusts (kts)
              </td>
              {days.map((day, dayIdx) =>
                day.hours.map((h, hourIdx) => {
                  const kts = h?.gustSpeedKts ?? 0;
                  return (
                    <td
                      key={colId(dayIdx, hourIdx)}
                      className={`px-0.5 py-1 text-center font-mono text-xs w-[44px] min-w-[44px] max-w-[44px] ${
                        "border-r border-b border-[color:var(--forecast-gridline)]"
                      } ${selectedCol === colId(dayIdx, hourIdx) ? "bg-primary/10" : (hourIdx % 2 === 0 ? "bg-[color:var(--forecast-stripe-even)]" : "bg-[color:var(--forecast-stripe-odd)]")}`}
                      style={{
                        backgroundColor: h ? getGustColor(kts) : "transparent",
                        color: h ? getWindSpeedTextColor(kts) : "inherit",
                      }}
                      onClick={() => setSelectedCol(selectedCol === colId(dayIdx, hourIdx) ? null : colId(dayIdx, hourIdx))}
                    >
                      {h ? Math.round(kts) : ""}
                    </td>
                  );
                })
              )}
            </tr>

            {/* Temperature row */}
            <tr>
              <td className="sticky left-0 z-20 bg-surface-container-low px-3 py-1.5 text-xs text-on-surface uppercase tracking-wider font-bold whitespace-nowrap border-r border-b border-[color:var(--forecast-gridline)]">
                Temp (°C)
              </td>
              {days.map((day, dayIdx) =>
                day.hours.map((h, hourIdx) => {
                  const temp = h?.temperatureC;
                  return (
                    <td
                      key={colId(dayIdx, hourIdx)}
                      className={`px-0.5 py-1 text-center font-mono text-xs w-[44px] min-w-[44px] max-w-[44px] ${
                        "border-r border-b border-[color:var(--forecast-gridline)]"
                      } ${selectedCol === colId(dayIdx, hourIdx) ? "bg-primary/10" : (hourIdx % 2 === 0 ? "bg-[color:var(--forecast-stripe-even)]" : "bg-[color:var(--forecast-stripe-odd)]")}`}
                      onClick={() => setSelectedCol(selectedCol === colId(dayIdx, hourIdx) ? null : colId(dayIdx, hourIdx))}
                    >
                      {temp != null ? (
                        <span style={{ color: getTempColor(temp) }}>{temp}°</span>
                      ) : null}
                    </td>
                  );
                })
              )}
            </tr>

            {/* Precipitation row */}
            <tr>
              <td className="sticky left-0 z-20 bg-surface-container-low px-3 py-1.5 text-xs text-on-surface uppercase tracking-wider font-bold whitespace-nowrap border-r border-b border-[color:var(--forecast-gridline)]">
                Rain (mm)
              </td>
              {days.map((day, dayIdx) =>
                day.hours.map((h, hourIdx) => {
                  const precip = h?.precipitationMm ?? 0;
                  return (
                    <td
                      key={colId(dayIdx, hourIdx)}
                      className={`px-0.5 py-1 text-center font-mono text-xs w-[44px] min-w-[44px] max-w-[44px] ${
                        "border-r border-b border-[color:var(--forecast-gridline)]"
                      } ${selectedCol === colId(dayIdx, hourIdx) ? "bg-primary/10" : (hourIdx % 2 === 0 ? "bg-[color:var(--forecast-stripe-even)]" : "bg-[color:var(--forecast-stripe-odd)]")}`}
                      style={precip > 0 ? { backgroundColor: getPrecipColor(precip) } : undefined}
                      onClick={() => setSelectedCol(selectedCol === colId(dayIdx, hourIdx) ? null : colId(dayIdx, hourIdx))}
                    >
                      {precip > 0 ? (
                        <span className="text-blue-300">{precip}</span>
                      ) : (
                        <span className="text-on-surface-variant/30">0</span>
                      )}
                    </td>
                  );
                })
              )}
            </tr>

            {/* Moon phase row — one per day, spans all intervals */}
            <tr>
              <td className="sticky left-0 z-20 bg-surface-container-low px-3 py-1.5 text-xs text-on-surface uppercase tracking-wider font-bold whitespace-nowrap border-r border-b border-[color:var(--forecast-gridline)]">
                Moon
              </td>
              {days.map((day, dayIdx) => {
                const moon = getMoonPhase(day.date);
                return day.hours.map((_, hourIdx) => (
                  <td
                    key={colId(dayIdx, hourIdx)}
                    className={`px-0.5 py-1 text-center w-[44px] min-w-[44px] max-w-[44px] ${
                      "border-r border-b border-[color:var(--forecast-gridline)]"
                    } ${selectedCol === colId(dayIdx, hourIdx) ? "bg-primary/10" : (hourIdx % 2 === 0 ? "bg-[color:var(--forecast-stripe-even)]" : "bg-[color:var(--forecast-stripe-odd)]")}`}
                    onClick={() => setSelectedCol(selectedCol === colId(dayIdx, hourIdx) ? null : colId(dayIdx, hourIdx))}
                  >
                    {hourIdx === Math.floor(day.hours.length / 2) ? (
                      <span title={moon.label} className="text-sm">{moon.emoji}</span>
                    ) : null}
                  </td>
                ));
              })}
            </tr>
          </tbody>
        </table>
      </div>

      {/* Wind speed legend */}
      <div className="flex items-center gap-3 px-4 py-2 border-t border-[color:var(--forecast-divider)] overflow-x-auto no-scrollbar">
        <span className="text-[10px] text-on-surface font-semibold uppercase tracking-wider shrink-0">Wind scale</span>
        {[
          { label: "<10", bg: getWindSpeedColor(5) },
          { label: "10-14", bg: getWindSpeedColor(12) },
          { label: "15-19", bg: getWindSpeedColor(17) },
          { label: "20-24", bg: getWindSpeedColor(22) },
          { label: "25-29", bg: getWindSpeedColor(27) },
          { label: "30+", bg: getWindSpeedColor(32) },
        ].map(({ label, bg }) => (
          <div key={label} className="flex items-center gap-1 shrink-0">
            <div className="w-3 h-3 rounded-sm" style={{ backgroundColor: bg }} />
            <span className="text-[10px] text-on-surface font-semibold font-mono">{label}</span>
          </div>
        ))}
        <span className="text-[10px] text-on-surface font-semibold ml-1 shrink-0">kts</span>
      </div>
    </div>
  );
}
