"use client";

import { useState } from "react";
import { TripWindow, Airport, FlexibleHorizon, TripDuration } from "@/types";
import { TripWindowCard } from "./trip-window-card";
import { SpotCardSkeleton } from "@/components/ui/loading-skeleton";

interface FlexibleResultsProps {
  windows: TripWindow[];
  loading: boolean;
  pricesLoading?: boolean;
  horizon: FlexibleHorizon;
  tripDuration: TripDuration;
  departureAirport?: Airport;
  region?: string;
}

export function FlexibleResults({
  windows,
  loading,
  pricesLoading,
  horizon,
  tripDuration,
  departureAirport,
  region,
}: FlexibleResultsProps) {
  const [showAll, setShowAll] = useState(false);
  const displayed = showAll ? windows : windows.slice(0, 9);

  const durationLabel = tripDuration === 7 ? "1-week" : tripDuration === 10 ? "10-day" : "2-week";
  const horizonLabel = horizon === 1 ? "month" : `${horizon} months`;

  return (
    <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-12 md:py-16">
      <div className="mb-8">
        <h2 className="text-2xl md:text-3xl font-bold text-slate-900">
          Best {durationLabel} trips in the next {horizonLabel}
        </h2>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 mt-2">
          <p className="text-sm text-slate-500">
            {windows.length} trip windows found
            {departureAirport && (
              <>
                {" "}· from {departureAirport.iata}
                {pricesLoading ? (
                  <span className="text-kite-400 animate-pulse"> · fetching prices...</span>
                ) : windows.some((w) => w.flightPrice !== undefined) ? (
                  <span> · ranked by best value</span>
                ) : null}
              </>
            )}
            {region && <> · {region}</>}
          </p>
        </div>

        {/* Climate data notice */}
        <div className="mt-3 flex items-start gap-2 rounded-lg bg-kite-50 border border-kite-200 p-3">
          <svg className="w-4 h-4 text-kite-500 mt-0.5 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
          </svg>
          <p className="text-xs text-kite-700">
            Wind scores are based on <strong>seasonal climate averages</strong> and best-month data for each spot.
            Actual conditions may vary. Book with flexibility when planning months ahead.
          </p>
        </div>
      </div>

      {loading ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
          {Array.from({ length: 6 }).map((_, i) => (
            <SpotCardSkeleton key={i} />
          ))}
        </div>
      ) : windows.length === 0 ? (
        <div className="text-center py-12">
          <p className="text-slate-500">No trip windows found. Try expanding your search horizon or region.</p>
        </div>
      ) : (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
            {displayed.map((tw, i) => (
              <TripWindowCard
                key={`${tw.spot.id}-${tw.startDate.toISOString()}`}
                window={tw}
                rank={i + 1}
                departureAirport={departureAirport}
              />
            ))}
          </div>

          {!showAll && windows.length > 9 && (
            <div className="text-center mt-8">
              <button
                onClick={() => setShowAll(true)}
                className="px-6 py-2.5 rounded-xl border border-slate-200 text-sm font-medium text-slate-600 hover:border-kite-400 hover:text-kite-600 transition-colors"
              >
                Show all {windows.length} trip windows
              </button>
            </div>
          )}
        </>
      )}
    </section>
  );
}
