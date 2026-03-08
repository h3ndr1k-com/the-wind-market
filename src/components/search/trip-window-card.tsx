"use client";

import { useState, useCallback } from "react";
import { TripWindow, Airport, FlightOffer } from "@/types";
import { windQualityLabel, windQualityBg, formatDateRange, daysBetween } from "@/lib/utils";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { FlightPanel } from "@/components/flights/flight-panel";

interface TripWindowCardProps {
  window: TripWindow;
  rank: number;
  departureAirport?: Airport;
}

export function TripWindowCard({ window: tw, rank, departureAirport }: TripWindowCardProps) {
  const { spot, startDate, endDate, windScore, avgWindSpeedKts, isInSeason, seasonOverlapDays } = tw;
  const days = daysBetween(startDate, endDate);
  const label = windQualityLabel(avgWindSpeedKts);

  const [expanded, setExpanded] = useState(false);
  const [flights, setFlights] = useState<FlightOffer[]>([]);
  const [flightsLoading, setFlightsLoading] = useState(false);
  const [flightsError, setFlightsError] = useState<string | null>(null);
  const [flightsMock, setFlightsMock] = useState(false);

  const hasPrice = tw.flightPrice !== undefined;
  const hasROI = tw.roiScore !== undefined;
  const displayScore = hasROI ? tw.roiScore! : windScore;

  const loadFlights = useCallback(async () => {
    if (!departureAirport) return;
    if (flights.length > 0) return;

    setFlightsLoading(true);
    setFlightsError(null);

    try {
      const params = new URLSearchParams({
        origin: departureAirport.iata,
        destination: spot.nearestAirport,
        departureDate: startDate.toISOString().split("T")[0],
        returnDate: endDate.toISOString().split("T")[0],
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
  }, [departureAirport, spot.nearestAirport, startDate, endDate, flights.length]);

  const handleClick = () => {
    const willExpand = !expanded;
    setExpanded(willExpand);
    if (willExpand && departureAirport && flights.length === 0) {
      loadFlights();
    }
  };

  return (
    <Card className="p-5 flex flex-col gap-3" hover={!expanded} onClick={handleClick}>
      {/* Header: rank + spot + price */}
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2 mb-1">
            <span className="text-xs font-bold text-kite-500">#{rank}</span>
            <h3 className="text-lg font-bold text-slate-900 truncate">{spot.name}</h3>
          </div>
          <p className="text-sm text-slate-500">{spot.country}</p>
        </div>
        <div className="text-right shrink-0">
          {hasPrice ? (
            <div className="flex flex-col items-end gap-0.5">
              <span className="text-lg font-bold text-slate-900">
                {tw.flightCurrency === "USD" ? "$" : "\u20AC"}{Math.round(tw.flightPrice!)}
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

      {/* Dates + wind score bar */}
      <div className="flex items-center gap-4 rounded-lg bg-slate-50 px-4 py-3">
        <div className="flex-1 min-w-0">
          <p className="text-sm font-semibold text-slate-900">
            {formatDateRange(startDate, endDate)}
          </p>
          <p className="text-xs text-slate-400">{days} days</p>
        </div>
        <div className="flex items-center gap-3 shrink-0">
          <div>
            <p className="text-2xl font-bold text-slate-900">{Math.round(avgWindSpeedKts)}</p>
            <p className="text-[10px] text-slate-400 text-center">kts avg</p>
          </div>
          <div className="w-16">
            <div className="w-full h-2 bg-slate-200 rounded-full overflow-hidden">
              <div
                className="h-full bg-kite-500 rounded-full transition-all"
                style={{ width: `${displayScore}%` }}
              />
            </div>
            <p className="text-[10px] text-slate-400 text-center mt-0.5">
              {hasROI ? `${displayScore}% ROI` : `${windScore}%`}
            </p>
          </div>
        </div>
      </div>

      {/* Tags */}
      <div className="flex flex-wrap gap-1.5">
        {tw.valueLabel && tw.valueLabel !== "No flights" && (
          <Badge
            label={tw.valueLabel}
            variant={
              tw.valueLabel === "Best value" ? "best-value"
                : tw.valueLabel === "Great value" ? "great-value"
                : tw.valueLabel === "Good value" ? "good-value"
                : "premium"
            }
          />
        )}
        {isInSeason ? (
          <Badge label="In season" variant="beginner" />
        ) : (
          <Badge label="Shoulder season" variant="default" />
        )}
        <Badge label={`${seasonOverlapDays}/${days} peak days`} variant="default" />
        {hasPrice && (
          <span
            className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium ${windQualityBg(avgWindSpeedKts)}`}
          >
            {label}
          </span>
        )}
        {spot.conditions.map((c) => (
          <Badge key={c} label={c} variant={c} />
        ))}
        <Badge label={spot.nearestAirport} variant="airport" />
        {departureAirport && (
          <span className="text-[10px] text-slate-400 self-center ml-1">
            {expanded ? "click to collapse" : "click for flights"}
          </span>
        )}
      </div>

      {/* Description */}
      <p className="text-sm text-slate-500 line-clamp-2">{spot.description}</p>

      {/* Expanded: flights */}
      {expanded && departureAirport && (
        <div onClick={(e) => e.stopPropagation()}>
          <FlightPanel
            offers={flights}
            loading={flightsLoading}
            error={flightsError}
            isMock={flightsMock}
            spotName={spot.name}
            origin={departureAirport.iata}
            destination={spot.nearestAirport}
          />
        </div>
      )}

      {expanded && !departureAirport && (
        <div className="mt-2 rounded-lg bg-slate-50 border border-slate-200 p-3">
          <p className="text-xs text-slate-500 text-center">
            Set your departure airport above to see flight prices
          </p>
        </div>
      )}
    </Card>
  );
}
