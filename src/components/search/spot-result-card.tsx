"use client";

import { useState, useCallback } from "react";
import { RankedSpot, Airport, DateRange, FlightOffer } from "@/types";
import { degreesToCardinal, windQualityLabel, windQualityBg } from "@/lib/utils";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { WindIndicator } from "@/components/ui/wind-indicator";
import { WindBar } from "@/components/ui/wind-bar";
import { FlightPanel } from "@/components/flights/flight-panel";

interface SpotResultCardProps {
  ranked: RankedSpot;
  rank?: number;
  departureAirport?: Airport;
  dateRange?: DateRange;
}

export function SpotResultCard({ ranked, rank, departureAirport, dateRange }: SpotResultCardProps) {
  const { spot, avgWindSpeedKts, peakWindSpeedKts, dominantDirection, forecast, compositeScore } = ranked;
  const label = windQualityLabel(avgWindSpeedKts);
  const cardinal = degreesToCardinal(dominantDirection);

  const [expanded, setExpanded] = useState(false);
  const [flights, setFlights] = useState<FlightOffer[]>([]);
  const [flightsLoading, setFlightsLoading] = useState(false);
  const [flightsError, setFlightsError] = useState<string | null>(null);
  const [flightsMock, setFlightsMock] = useState(false);

  const loadFlights = useCallback(async () => {
    if (!departureAirport || !dateRange) return;
    if (flights.length > 0) return; // already loaded

    setFlightsLoading(true);
    setFlightsError(null);

    try {
      const params = new URLSearchParams({
        origin: departureAirport.iata,
        destination: spot.nearestAirport,
        departureDate: dateRange.from.toISOString().split("T")[0],
        returnDate: dateRange.to.toISOString().split("T")[0],
      });

      const res = await fetch(`/api/flights?${params}`);
      if (!res.ok) throw new Error(`Flight search failed: ${res.status}`);

      const data = await res.json();
      setFlights(data.offers || []);
      setFlightsMock(!!data.mock);
    } catch (err) {
      setFlightsError(err instanceof Error ? err.message : "Failed to load flights");
    } finally {
      setFlightsLoading(false);
    }
  }, [departureAirport, dateRange, spot.nearestAirport, flights.length]);

  const handleClick = () => {
    const willExpand = !expanded;
    setExpanded(willExpand);
    if (willExpand && departureAirport && dateRange && flights.length === 0) {
      loadFlights();
    }
  };

  const canShowFlights = !!departureAirport && !!dateRange;
  const hasPrice = ranked.flightPrice !== undefined;
  const hasROI = ranked.roiScore !== undefined;
  const displayScore = hasROI ? ranked.roiScore! : compositeScore;

  return (
    <Card className="p-5 flex flex-col gap-3" hover={!expanded} onClick={handleClick}>
      {/* Header with price */}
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
        <div className="text-right flex flex-col items-end gap-1">
          {hasPrice ? (
            <div className="flex flex-col items-end gap-0.5">
              <span className="text-lg font-bold text-slate-900">
                {ranked.flightCurrency === "USD" ? "$" : "\u20AC"}{Math.round(ranked.flightPrice!)}
              </span>
              <span className="text-[10px] text-slate-400">round trip</span>
            </div>
          ) : (
            <span
              className={`inline-block text-xs font-semibold rounded-full px-2.5 py-1 ${windQualityBg(avgWindSpeedKts)}`}
            >
              {label}
            </span>
          )}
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
        {ranked.valueLabel && ranked.valueLabel !== "No flights" && (
          <Badge
            label={ranked.valueLabel}
            variant={
              ranked.valueLabel === "Best value" ? "best-value"
                : ranked.valueLabel === "Great value" ? "great-value"
                : ranked.valueLabel === "Good value" ? "good-value"
                : "premium"
            }
          />
        )}
        <span
          className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium ${windQualityBg(avgWindSpeedKts)}`}
        >
          {label}
        </span>
        {spot.conditions.map((c) => (
          <Badge key={c} label={c} variant={c} />
        ))}
        {spot.skillLevels.map((s) => (
          <Badge key={s} label={s} variant={s} />
        ))}
        <Badge label={spot.nearestAirport} variant="airport" />
      </div>

      {/* Description */}
      <p className="text-sm text-slate-500 line-clamp-2">{spot.description}</p>

      {/* Score bar — shows ROI score when available, otherwise composite */}
      <div className="flex items-center justify-between pt-1 border-t border-slate-100">
        <div className="flex items-center gap-1.5">
          <span className="text-xs text-slate-400">
            {hasROI ? "Value score" : "Match score"}
          </span>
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
              style={{ width: `${displayScore}%` }}
            />
          </div>
          <span className="text-xs font-semibold text-slate-600">{displayScore}%</span>
        </div>
      </div>

      {/* Expanded: Flight panel */}
      {expanded && canShowFlights && (
        <div onClick={(e) => e.stopPropagation()}>
          <FlightPanel
            offers={flights}
            loading={flightsLoading}
            error={flightsError}
            isMock={flightsMock}
            spotName={spot.name}
            origin={departureAirport!.iata}
            destination={spot.nearestAirport}
          />
        </div>
      )}

      {expanded && !canShowFlights && (
        <div className="mt-2 rounded-lg bg-slate-50 border border-slate-200 p-3">
          <p className="text-xs text-slate-500 text-center">
            Set your departure airport above to see flight prices
          </p>
        </div>
      )}
    </Card>
  );
}
