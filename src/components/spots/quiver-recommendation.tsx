"use client";

import { HourlyWind } from "@/types";
import { useSportMode } from "@/components/providers/sport-mode-provider";
import { useMemo } from "react";

interface QuiverRecommendationProps {
  hourly: HourlyWind[];
}

interface Bucket {
  label: string;
  minKts: number;
  maxKts: number;
  colorClass: string;
  bgClass: string;
}

const KITE_BUCKETS: Bucket[] = [
  { label: "8m", minKts: 20, maxKts: 99, colorClass: "bg-orange-500", bgClass: "bg-orange-500/10" },
  { label: "12m", minKts: 15, maxKts: 19.9, colorClass: "bg-yellow-400", bgClass: "bg-yellow-400/10" },
  { label: "15m", minKts: 12, maxKts: 14.9, colorClass: "bg-emerald-500", bgClass: "bg-emerald-500/10" },
];

const WING_BUCKETS: Bucket[] = [
  { label: "4m", minKts: 20, maxKts: 99, colorClass: "bg-orange-500", bgClass: "bg-orange-500/10" },
  { label: "5m", minKts: 15, maxKts: 19.9, colorClass: "bg-yellow-400", bgClass: "bg-yellow-400/10" },
  { label: "7m", minKts: 10, maxKts: 14.9, colorClass: "bg-emerald-500", bgClass: "bg-emerald-500/10" },
];

export function QuiverRecommendation({ hourly }: QuiverRecommendationProps) {
  const { sportMode } = useSportMode();
  
  const buckets = sportMode === "wing" ? WING_BUCKETS : KITE_BUCKETS;

  const stats = useMemo(() => {
    // only consider daytime hours
    const daytime = hourly.filter((h) => {
      const hour = parseInt(h.time.split("T")[1].split(":")[0], 10);
      return hour >= 8 && hour <= 18;
    });

    const totalDaytime = daytime.length;
    if (totalDaytime === 0) return buckets.map(b => ({ ...b, pct: 0, count: 0 }));

    const counts = buckets.map(b => {
      const count = daytime.filter(h => h.windSpeedKts >= b.minKts && h.windSpeedKts <= b.maxKts).length;
      return {
        ...b,
        count,
        pct: Math.round((count / totalDaytime) * 100)
      };
    });

    return counts;
  }, [hourly, buckets]);

  const hasData = stats.some(s => s.count > 0);

  return (
    <div className="bg-surface-container-low p-8 rounded-xl border border-outline-variant/10">
      <div className="flex items-center gap-3 mb-6">
        <span className="material-symbols-outlined text-primary">kitesurfing</span>
        <h3 className="font-headline text-2xl font-bold uppercase tracking-tight">
          Recommended Quiver
        </h3>
      </div>
      
      {!hasData ? (
        <p className="text-sm text-on-surface-variant">Not enough wind forecast for riding.</p>
      ) : (
        <div className="flex flex-col gap-5 max-w-sm">
          {stats.map((stat, i) => (
            <div key={i} className="flex items-center gap-4">
              <div className="w-12 shrink-0 flex flex-col items-center gap-1">
                {/* We use a simple material icon to represent the kite/wing */}
                <span className={`material-symbols-outlined text-2xl ${stat.count > 0 ? "text-primary" : "text-outline-variant"}`}>
                  {sportMode === "wing" ? "paragliding" : "kitesurfing"}
                </span>
                <span className="text-xs font-bold text-on-surface uppercase tracking-wider">{stat.label}</span>
              </div>
              
              <div className="flex-1 flex items-center gap-3">
                <div className="h-4 w-full bg-surface-container-highest rounded-full overflow-hidden">
                  <div 
                    className={`h-full rounded-full ${stat.colorClass} shadow-sm transition-all duration-1000 ease-out`}
                    style={{ width: `${stat.pct}%` }}
                  />
                </div>
                <span className="text-sm font-bold w-9 text-right">{stat.pct}%</span>
              </div>
            </div>
          ))}
        </div>
      )}
      
      <p className="text-xs text-on-surface-variant mt-6 uppercase tracking-wider">
        Based on % of daylight hours in ideal wind range
      </p>
    </div>
  );
}
