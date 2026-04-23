"use client";

import Link from "next/link";
import { useMemo } from "react";
import { RankedSpot } from "@/types";
import { degreesToCardinal, windQualityLabel } from "@/lib/utils";
import { WindIndicator } from "@/components/ui/wind-indicator";
import { WindBar } from "@/components/ui/wind-bar";
import { StarRating } from "@/components/ui/star-rating";
import { calculateWindValueScore, kiteableHoursPct } from "@/lib/scoring";

interface HeroSpotCardProps {
  spot: RankedSpot;
  rank: number;
}

const RANK_LABELS = ["", "1st", "2nd", "3rd"];

function windBadgeStyle(speedKts: number): string {
  if (speedKts < 8) return "bg-surface-bright/20 text-white/60";
  if (speedKts < 12) return "bg-sky-400/30 text-sky-100";
  if (speedKts < 20) return "bg-emerald-400/30 text-emerald-100";
  if (speedKts < 30) return "bg-amber-400/30 text-amber-100";
  return "bg-red-400/30 text-red-100";
}

export function HeroSpotCard({ spot, rank }: HeroSpotCardProps) {
  const { avgWindSpeedKts, peakWindSpeedKts, dominantDirection, forecast } = spot;
  const label = windQualityLabel(avgWindSpeedKts);
  const cardinal = degreesToCardinal(dominantDirection);
  const windValueScore = useMemo(
    () =>
      calculateWindValueScore({
        avgWindKts: avgWindSpeedKts,
        rideableHoursPct: kiteableHoursPct(forecast, 12),
        estimatedFlightCost: null,
      }),
    [avgWindSpeedKts, forecast]
  );

  return (
    <Link href={`/spots/${spot.spot.id}`} className="block">
    <div className="rounded-2xl bg-surface-bright/10 backdrop-blur-md border border-white/20 p-5 md:p-6 flex flex-col gap-3 hover:bg-surface-bright/20 transition-colors cursor-pointer">
      <div className="flex items-center justify-between">
        <span className="text-xs font-semibold text-white/70 uppercase tracking-wider">
          {RANK_LABELS[rank]}
        </span>
        <span
          className={`text-xs font-medium rounded-full px-2.5 py-0.5 ${windBadgeStyle(avgWindSpeedKts)}`}
        >
          {label}
        </span>
      </div>

      <div>
        <h3 className="text-xl font-bold text-white">{spot.spot.name}</h3>
        <p className="text-sm text-white/60">{spot.spot.country}</p>
      </div>

      <div className="flex items-end gap-4">
        <div>
          <span className="text-4xl font-bold text-white">
            {Math.round(avgWindSpeedKts)}
          </span>
          <span className="text-sm text-white/60 ml-1">kts</span>
        </div>
        <div className="flex items-center gap-2 mb-1">
          <WindIndicator
            directionDeg={dominantDirection}
            speedKts={avgWindSpeedKts}
            size="sm"
          />
          <span className="text-sm text-white/70">{cardinal}</span>
        </div>
        <div className="mb-1">
          <p className="text-xs text-white/50">
            Gusts {Math.round(peakWindSpeedKts)} kts
          </p>
        </div>
      </div>

      <div className="flex items-center gap-2">
        <StarRating score={windValueScore.stars} size="sm" showNumeric />
        <span className="text-[10px] uppercase tracking-widest font-bold text-white/60">
          Wind Value
        </span>
      </div>

      <WindBar hourlyData={forecast.slice(0, 12)} compact />
    </div>
    </Link>
  );
}
