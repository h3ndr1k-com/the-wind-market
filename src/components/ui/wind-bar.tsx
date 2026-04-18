"use client";

import { HourlyWind } from "@/types";
import { useSportMode } from "@/components/providers/sport-mode-provider";
import { SPORT_CONFIG } from "@/lib/sport-config";

interface WindBarProps {
  hourlyData: HourlyWind[];
  compact?: boolean;
  maxBars?: number;
}

function barColor(speedKts: number): string {
  if (speedKts < 8) return "bg-surface-container-highest";
  if (speedKts < 12) return "bg-sky-400";
  if (speedKts < 20) return "bg-emerald-400";
  if (speedKts < 30) return "bg-amber-400";
  return "bg-red-400";
}

export function WindBar({ hourlyData, compact = false, maxBars = 24 }: WindBarProps) {
  const { sportMode } = useSportMode();
  const data = hourlyData.slice(0, maxBars);
  if (data.length === 0) return null;

  const cfg = SPORT_CONFIG[sportMode];
  const maxSpeed = Math.max(...data.map((h) => h.windSpeedKts), 30);
  const kiteableHours = data.filter((h) => h.windSpeedKts >= cfg.minKts).length;
  const barHeight = compact ? "h-8" : "h-12";

  return (
    <div className="w-full">
      <div className={`flex items-end gap-px ${barHeight}`}>
        {data.map((h, i) => {
          const height = Math.max((h.windSpeedKts / maxSpeed) * 100, 4);
          return (
            <div
              key={i}
              className={`flex-1 rounded-t-sm ${barColor(h.windSpeedKts)} min-w-[2px]`}
              style={{ height: `${height}%` }}
              title={`${h.time.split("T")[1]?.slice(0, 5) || ""}: ${Math.round(h.windSpeedKts)} kts`}
            />
          );
        })}
      </div>
      {!compact && (
        <p className="text-xs text-on-surface-variant mt-1">
          {kiteableHours} {cfg.verb.replace("able", "")} {kiteableHours === 1 ? "hour" : "hours"}
        </p>
      )}
    </div>
  );
}
