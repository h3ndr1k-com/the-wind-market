"use client";

import { RankedSpot } from "@/types";
import { degreesToCardinal, windQualityLabel, windQualityBg } from "@/lib/utils";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { WindIndicator } from "@/components/ui/wind-indicator";
import { WindBar } from "@/components/ui/wind-bar";

interface SpotCardProps {
  ranked: RankedSpot;
  rank?: number;
}

export function SpotCard({ ranked, rank }: SpotCardProps) {
  const { spot, avgWindSpeedKts, peakWindSpeedKts, dominantDirection, forecast, compositeScore } = ranked;
  const label = windQualityLabel(avgWindSpeedKts);
  const cardinal = degreesToCardinal(dominantDirection);

  return (
    <Card className="p-5 flex flex-col gap-3">
      {/* Header */}
      <div className="flex items-start justify-between">
        <div>
          <div className="flex items-center gap-2">
            {rank && (
              <span className="text-xs font-bold text-kite-500">#{rank}</span>
            )}
            <h3 className="text-lg font-bold text-slate-900">{spot.name}</h3>
          </div>
          <p className="text-sm text-slate-500">{spot.country}</p>
        </div>
        <div className="text-right">
          <span
            className={`inline-block text-xs font-semibold rounded-full px-2.5 py-1 ${windQualityBg(avgWindSpeedKts)}`}
          >
            {label}
          </span>
        </div>
      </div>

      {/* Wind stats */}
      <div className="flex items-end gap-4">
        <div>
          <span className="text-3xl font-bold text-slate-900">
            {Math.round(avgWindSpeedKts)}
          </span>
          <span className="text-sm text-slate-500 ml-1">kts avg</span>
        </div>
        <div className="flex items-center gap-1.5 mb-1">
          <WindIndicator
            directionDeg={dominantDirection}
            speedKts={avgWindSpeedKts}
            size="sm"
          />
          <span className="text-sm text-slate-600">{cardinal}</span>
        </div>
        <div className="mb-1">
          <p className="text-xs text-slate-400">
            Gusts {Math.round(peakWindSpeedKts)} kts
          </p>
        </div>
      </div>

      {/* Wind bar chart */}
      <WindBar hourlyData={forecast} />

      {/* Badges */}
      <div className="flex flex-wrap gap-1.5">
        {spot.conditions.map((c) => (
          <Badge key={c} label={c} variant={c} />
        ))}
        {spot.skillLevels.map((s) => (
          <Badge key={s} label={s} variant={s} />
        ))}
      </div>

      {/* Description */}
      <p className="text-sm text-slate-500 line-clamp-2">{spot.description}</p>

      {/* Score + data source */}
      <div className="flex items-center justify-between pt-1 border-t border-slate-100">
        <div className="flex items-center gap-1.5">
          <span className="text-xs text-slate-400">Match score</span>
          {ranked.dataSource === "climate" && (
            <span className="text-[10px] bg-amber-100 text-amber-600 px-1.5 py-0.5 rounded-full font-medium">est.</span>
          )}
          {ranked.dataSource === "mixed" && (
            <span className="text-[10px] bg-blue-100 text-blue-600 px-1.5 py-0.5 rounded-full font-medium">mixed</span>
          )}
        </div>
        <div className="flex items-center gap-2">
          <div className="w-20 h-1.5 bg-slate-100 rounded-full overflow-hidden">
            <div
              className="h-full bg-kite-500 rounded-full"
              style={{ width: `${compositeScore}%` }}
            />
          </div>
          <span className="text-xs font-semibold text-slate-600">{compositeScore}%</span>
        </div>
      </div>
    </Card>
  );
}
