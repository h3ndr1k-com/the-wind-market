"use client";

import Link from "next/link";
import { RankedLocation } from "@/types";
import { degreesToCardinal } from "@/lib/utils";
import { windQualityLabel, windChipStyle } from "@/lib/wind-color";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { WindIndicator } from "@/components/ui/wind-indicator";
import { WindBar } from "@/components/ui/wind-bar";

interface LocationCardProps {
  ranked: RankedLocation;
  rank?: number;
}

export function LocationCard({ ranked, rank }: LocationCardProps) {
  const { location, bestSpot, spotCount, compositeScore } = ranked;
  const { avgWindSpeedKts, peakWindSpeedKts, dominantDirection, forecast } = bestSpot;
  const label = windQualityLabel(avgWindSpeedKts);
  const cardinal = degreesToCardinal(dominantDirection);

  // Aggregate conditions from best spot (representative)
  const conditions = bestSpot.spot.conditions;
  const skillLevels = bestSpot.spot.skillLevels;

  return (
    <Link href={`/locations/${location.slug}`} className="block group">
      <Card className="p-5 flex flex-col gap-3 card-hover cursor-pointer">
        {/* Header */}
        <div className="flex items-start justify-between">
          <div>
            <div className="flex items-center gap-2">
              {rank && (
                <span className="text-xs font-bold text-kite-500">#{rank}</span>
              )}
              <h3 className="text-lg font-bold text-on-surface">{location.name}</h3>
            </div>
            <div className="flex items-center gap-2 mt-0.5">
              <p className="text-sm text-on-surface-variant">{location.country}</p>
              {spotCount > 1 && (
                <span className="text-xs bg-kite-50 text-kite-600 font-medium px-2 py-0.5 rounded-full">
                  {spotCount} spots
                </span>
              )}
            </div>
          </div>
          <div className="text-right">
            <span
              className="inline-block text-xs font-semibold rounded-full px-2.5 py-1"
              style={windChipStyle(avgWindSpeedKts)}
            >
              {label}
            </span>
          </div>
        </div>

        {/* Wind stats */}
        <div className="flex items-end gap-4">
          <div>
            <span className="text-3xl font-bold text-on-surface">
              {Math.round(avgWindSpeedKts)}
            </span>
            <span className="text-sm text-on-surface-variant ml-1">kts avg</span>
          </div>
          <div className="flex items-center gap-1.5 mb-1">
            <WindIndicator
              directionDeg={dominantDirection}
              speedKts={avgWindSpeedKts}
              size="sm"
            />
            <span className="text-sm text-on-surface-variant">{cardinal}</span>
          </div>
          <div className="mb-1">
            <p className="text-xs text-on-surface-variant">
              Gusts {Math.round(peakWindSpeedKts)} kts
            </p>
          </div>
        </div>

        {/* Wind bar chart */}
        <WindBar hourlyData={forecast} />

        {/* Badges */}
        <div className="flex flex-wrap gap-1.5">
          {conditions.map((c) => (
            <Badge key={c} label={c} variant={c} />
          ))}
          {skillLevels.map((s) => (
            <Badge key={s} label={s} variant={s} />
          ))}
        </div>

        {/* Description */}
        <p className="text-sm text-on-surface-variant line-clamp-2">{location.description}</p>

        {/* Score */}
        <div className="flex items-center justify-between pt-1 border-t border-outline-variant">
          <span className="text-xs text-on-surface-variant">Match score</span>
          <div className="flex items-center gap-2">
            <div className="w-20 h-1.5 bg-surface-container rounded-full overflow-hidden">
              <div
                className="h-full bg-kite-500 rounded-full"
                style={{ width: `${compositeScore}%` }}
              />
            </div>
            <span className="text-xs font-semibold text-on-surface-variant">{compositeScore}%</span>
          </div>
        </div>
      </Card>
    </Link>
  );
}
