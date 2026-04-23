"use client";

import Link from "next/link";
import { useMemo } from "react";
import { RankedSpot } from "@/types";
import { degreesToCardinal, windQualityLabel, windQualityBg } from "@/lib/utils";
import { SPOT_DIRECTIONS } from "@/lib/spot-directions";
import { directionVerdict } from "@/lib/direction";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { WindIndicator } from "@/components/ui/wind-indicator";
import { WindBar } from "@/components/ui/wind-bar";
import { WindValueBlock } from "@/components/ui/wind-value-block";
import { useFlightPrice } from "@/hooks/useFlightPrice";
import { FlightPriceChip } from "@/components/ui/flight-price-chip";
import { calculateWindValueScore, kiteableHoursPct } from "@/lib/scoring";

interface SpotCardProps {
  ranked: RankedSpot;
  rank?: number;
  // New optional price props — all absent = Phase 1 identical rendering
  origin?: string;
  depart?: string | null;
  returnDate?: string | null;
}

export function SpotCard({ ranked, rank, origin, depart, returnDate }: SpotCardProps) {
  const { spot, avgWindSpeedKts, peakWindSpeedKts, dominantDirection, forecast } = ranked;
  const { price, loading, unavailable } = useFlightPrice({
    origin: origin || null,
    destination: spot.nearestAirport,
    depart: depart ?? null,
    returnDate: returnDate ?? null,
  });
  const label = windQualityLabel(avgWindSpeedKts);
  const cardinal = degreesToCardinal(dominantDirection);
  const dir = SPOT_DIRECTIONS[spot.id];
  const verdict = dir
    ? directionVerdict(
        { usableDirections: dir.usableDirections, shoreNormalDeg: dir.shoreNormalDeg },
        dominantDirection
      )
    : "unknown";

  // Wind Value: wind quality + (optional) flight cost. Feeds the flight amount
  // from the already-loaded price — no extra Amadeus call.
  const windValueScore = useMemo(() => {
    const rideablePct = kiteableHoursPct(forecast, 12);
    const flightCost = price ? parseFloat(price.amount) : null;
    return calculateWindValueScore({
      avgWindKts: avgWindSpeedKts,
      rideableHoursPct: rideablePct,
      estimatedFlightCost: flightCost,
    });
  }, [forecast, avgWindSpeedKts, price]);

  return (
    <Link href={`/spots/${spot.id}`} className="block group">
    <Card className="p-5 flex flex-col gap-3 card-hover cursor-pointer">
      {/* Header */}
      <div className="flex items-start justify-between">
        <div>
          <div className="flex items-center gap-2">
            {rank && (
              <span className="text-xs font-bold text-kite-500">#{rank}</span>
            )}
            <h3 className="text-lg font-bold text-on-surface">{spot.name}</h3>
          </div>
          <p className="text-sm text-on-surface-variant">{spot.country}</p>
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
          {verdict === "offshore" && (
            <span className="text-[9px] font-bold uppercase tracking-wider text-error bg-error/15 rounded-full px-1.5 py-0.5">
              Offshore
            </span>
          )}
        </div>
        <div className="mb-1">
          <p className="text-xs text-on-surface-variant">
            Gusts {Math.round(peakWindSpeedKts)} kts
          </p>
        </div>
      </div>

      {/* Flight price chip — only shown when origin is set */}
      {origin && (
        <FlightPriceChip
          status={loading ? "loading" : unavailable || !price ? "unavailable" : "price"}
          price={price}
          size="sm"
        />
      )}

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
      <p className="text-sm text-on-surface-variant line-clamp-2">{spot.description}</p>

      {/* Wind Value */}
      <div className="flex items-center justify-between pt-1 border-t border-outline-variant">
        <WindValueBlock score={windValueScore} variant="compact" />
      </div>
    </Card>
    </Link>
  );
}
