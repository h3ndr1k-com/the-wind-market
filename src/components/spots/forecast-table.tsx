"use client";

import { useMemo, useState } from "react";
import { HourlyWind } from "@/types";
import { recommendKiteSize } from "@/lib/scoring";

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
  if (kts < 10) return "rgba(148, 163, 184, 0.25)"; // muted slate
  if (kts < 15) return "rgba(179, 217, 232, 0.5)"; // light blue
  if (kts < 20) return "rgba(91, 184, 212, 0.6)"; // cyan
  if (kts < 25) return "rgba(212, 168, 67, 0.6)"; // wind gold
  if (kts < 30) return "rgba(196, 101, 58, 0.65)"; // terracotta
  return "rgba(139, 26, 26, 0.7)"; // deep red
}

function getWindSpeedTextColor(kts: number): string {
  if (kts < 10) return "rgba(148, 163, 184, 0.8)";
  return "#fff";
}

function getGustColor(kts: number): string {
  if (kts < 10) return "rgba(148, 163, 184, 0.15)";
  if (kts < 15) return "rgba(179, 217, 232, 0.3)";
  if (kts < 20) return "rgba(91, 184, 212, 0.35)";
  if (kts < 25) return "rgba(212, 168, 67, 0.35)";
  if (kts < 30) return "rgba(196, 101, 58, 0.4)";
  return "rgba(139, 26, 26, 0.45)";
}

function getKiteSizeBadgeColor(kts: number): string {
  if (kts < 15) return "transparent";
  if (kts < 20) return "rgba(34, 197, 94, 0.7)"; // green - light wind
  if (kts < 25) return "rgba(212, 168, 67, 0.8)"; // gold - prime
  if (kts < 30) return "rgba(196, 101, 58, 0.8)"; // terracotta - strong
  return "rgba(239, 68, 68, 0.8)"; // red - overpowered
}

function getTempColor(tempC: number): string {
  if (tempC <= 0) return "#93c5fd"; // blue
  if (tempC <= 10) return "#bfdbfe";
  if (tempC <= 20) return "#e2e8f0";
  if (tempC <= 30) return "#fde68a";
  return "#fca5a5"; // red
}

function getPrecipColor(mm: number): string {
  if (mm <= 0) return "transparent";
  if (mm < 0.5) return "rgba(148, 163, 184, 0.3)";
  if (mm < 2) return "rgba(96, 165, 250, 0.4)";
  return "rgba(59, 130, 246, 0.5)";
}

// Parse kite size to just the number for display
function kiteSizeNumber(sizeStr: string): string {
  const match = sizeStr.match(/(\d+)/);
  return match ? match[1] : "";
}

interface ForecastTableProps {
  hourly: HourlyWind[];
  sportMode?: "kite" | "wing";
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

  const totalColumns = days.reduce((sum, d) => sum + d.hours.length, 0);
  const colId = (dayIdx: number, hourIdx: number) => `${dayIdx}-${hourIdx}`;

  return (
    <div className="w-full overflow-hidden rounded-xl border border-outline-variant/20 bg-surface-container-low">
      {/* Day tabs */}
      <div className="flex border-b border-outline-variant/20 overflow-x-auto no-scrollbar">
        {days.map((day, i) => (
          <div
            key={day.date}
            className={`flex-shrink-0 flex flex-col items-center justify-center px-3 py-2 min-w-0 border-r border-outline-variant/10 last:border-r-0 ${
              day.isWeekend ? "text-primary" : "text-on-surface-variant"
            }`}
            style={{ width: `${(day.hours.length / totalColumns) * 100}%`, minWidth: `${day.hours.length * 44}px` }}
          >
            <span className="text-[10px] font-bold uppercase tracking-wider">{day.dayLabel}</span>
            <span className="text-xs font-semibold">{day.dateLabel}</span>
          </div>
        ))}
      </div>

      {/* Scrollable table body */}
      <div className="overflow-x-auto no-scrollbar">
        <table className="w-max min-w-full border-collapse" role="table">
          <thead>
            {/* Time row */}
            <tr>
              <th className="sticky left-0 z-20 bg-surface-container-low px-3 py-1.5 text-left text-[10px] text-on-surface-variant uppercase tracking-wider font-medium whitespace-nowrap min-w-[100px]">
                Interval
              </th>
              {days.map((day, dayIdx) =>
                day.hours.map((_, hourIdx) => (
                  <th
                    key={colId(dayIdx, hourIdx)}
                    className={`px-1 py-1.5 text-center text-xs font-mono font-semibold min-w-[44px] ${
                      hourIdx === 0 ? "border-l border-outline-variant/20" : ""
                    } ${selectedCol === colId(dayIdx, hourIdx) ? "bg-primary/10" : ""}`}
                    onClick={() => setSelectedCol(selectedCol === colId(dayIdx, hourIdx) ? null : colId(dayIdx, hourIdx))}
                  >
                    <span className="text-on-surface-variant">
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
              <td className="sticky left-0 z-20 bg-surface-container-low px-3 py-1.5 text-[10px] text-on-surface-variant uppercase tracking-wider font-medium whitespace-nowrap">
                Kite size
              </td>
              {days.map((day, dayIdx) =>
                day.hours.map((h, hourIdx) => {
                  const kts = h?.windSpeedKts ?? 0;
                  const minKts = sportMode === "wing" ? 10 : 15;
                  const sizeStr = h ? recommendKiteSize(kts, sportMode) : "";
                  const sizeNum = kiteSizeNumber(sizeStr);
                  const showBadge = kts >= minKts;
                  const badgeBg = getKiteSizeBadgeColor(kts);

                  return (
                    <td
                      key={colId(dayIdx, hourIdx)}
                      className={`px-0.5 py-1 text-center min-w-[44px] ${
                        hourIdx === 0 ? "border-l border-outline-variant/20" : ""
                      } ${selectedCol === colId(dayIdx, hourIdx) ? "bg-primary/10" : ""}`}
                      onClick={() => setSelectedCol(selectedCol === colId(dayIdx, hourIdx) ? null : colId(dayIdx, hourIdx))}
                    >
                      {showBadge && sizeNum ? (
                        <span
                          className="inline-flex items-center justify-center rounded-md text-[11px] font-mono font-bold min-w-[28px] px-1 py-0.5"
                          style={{ backgroundColor: badgeBg, color: "#fff" }}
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
              <td className="sticky left-0 z-20 bg-surface-container-low px-3 py-1.5 text-[10px] text-on-surface-variant uppercase tracking-wider font-medium whitespace-nowrap">
                Direction
              </td>
              {days.map((day, dayIdx) =>
                day.hours.map((h, hourIdx) => (
                  <td
                    key={colId(dayIdx, hourIdx)}
                    className={`px-0.5 py-1 text-center min-w-[44px] ${
                      hourIdx === 0 ? "border-l border-outline-variant/20" : ""
                    } ${selectedCol === colId(dayIdx, hourIdx) ? "bg-primary/10" : ""}`}
                    onClick={() => setSelectedCol(selectedCol === colId(dayIdx, hourIdx) ? null : colId(dayIdx, hourIdx))}
                  >
                    {h ? (
                      <span
                        className="inline-block text-on-surface-variant text-sm"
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
              <td className="sticky left-0 z-20 bg-surface-container-low px-3 py-1.5 text-[10px] text-on-surface-variant uppercase tracking-wider font-medium whitespace-nowrap">
                Wind (kts)
              </td>
              {days.map((day, dayIdx) =>
                day.hours.map((h, hourIdx) => {
                  const kts = h?.windSpeedKts ?? 0;
                  return (
                    <td
                      key={colId(dayIdx, hourIdx)}
                      className={`px-0.5 py-1 text-center font-mono text-xs font-bold min-w-[44px] ${
                        hourIdx === 0 ? "border-l border-outline-variant/20" : ""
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
              <td className="sticky left-0 z-20 bg-surface-container-low px-3 py-1.5 text-[10px] text-on-surface-variant uppercase tracking-wider font-medium whitespace-nowrap">
                Gusts (kts)
              </td>
              {days.map((day, dayIdx) =>
                day.hours.map((h, hourIdx) => {
                  const kts = h?.gustSpeedKts ?? 0;
                  return (
                    <td
                      key={colId(dayIdx, hourIdx)}
                      className={`px-0.5 py-1 text-center font-mono text-xs min-w-[44px] ${
                        hourIdx === 0 ? "border-l border-outline-variant/20" : ""
                      } ${selectedCol === colId(dayIdx, hourIdx) ? "bg-primary/10" : ""}`}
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
              <td className="sticky left-0 z-20 bg-surface-container-low px-3 py-1.5 text-[10px] text-on-surface-variant uppercase tracking-wider font-medium whitespace-nowrap">
                Temp (°C)
              </td>
              {days.map((day, dayIdx) =>
                day.hours.map((h, hourIdx) => {
                  const temp = h?.temperatureC;
                  return (
                    <td
                      key={colId(dayIdx, hourIdx)}
                      className={`px-0.5 py-1 text-center font-mono text-xs min-w-[44px] ${
                        hourIdx === 0 ? "border-l border-outline-variant/20" : ""
                      } ${selectedCol === colId(dayIdx, hourIdx) ? "bg-primary/10" : ""}`}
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
              <td className="sticky left-0 z-20 bg-surface-container-low px-3 py-1.5 text-[10px] text-on-surface-variant uppercase tracking-wider font-medium whitespace-nowrap">
                Rain (mm)
              </td>
              {days.map((day, dayIdx) =>
                day.hours.map((h, hourIdx) => {
                  const precip = h?.precipitationMm ?? 0;
                  return (
                    <td
                      key={colId(dayIdx, hourIdx)}
                      className={`px-0.5 py-1 text-center font-mono text-xs min-w-[44px] ${
                        hourIdx === 0 ? "border-l border-outline-variant/20" : ""
                      } ${selectedCol === colId(dayIdx, hourIdx) ? "bg-primary/10" : ""}`}
                      style={{ backgroundColor: getPrecipColor(precip) }}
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
          </tbody>
        </table>
      </div>

      {/* Wind speed legend */}
      <div className="flex items-center gap-3 px-4 py-2 border-t border-outline-variant/10 overflow-x-auto no-scrollbar">
        <span className="text-[9px] text-on-surface-variant uppercase tracking-wider shrink-0">Wind scale</span>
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
            <span className="text-[9px] text-on-surface-variant font-mono">{label}</span>
          </div>
        ))}
        <span className="text-[9px] text-on-surface-variant ml-1 shrink-0">kts</span>
      </div>
    </div>
  );
}
