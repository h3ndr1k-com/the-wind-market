"use client";

import { useState } from "react";
import { RankedSpot, DateRange, Airport } from "@/types";
import { formatDateRange, daysBetween } from "@/lib/utils";
import { getForecastCoverage } from "@/lib/climate";
import { SpotResultCard } from "@/components/search/spot-result-card";
import { SpotCardSkeleton } from "@/components/ui/loading-skeleton";

interface SearchResultsProps {
  results: RankedSpot[];
  loading: boolean;
  pricesLoading?: boolean;
  dateRange: DateRange;
  hasLocation: boolean;
  departureAirport?: Airport;
  region?: string;
}

export function SearchResults({
  results,
  loading,
  pricesLoading,
  dateRange,
  hasLocation,
  departureAirport,
  region,
}: SearchResultsProps) {
  const [showAll, setShowAll] = useState(false);
  const displayed = showAll ? results : results.slice(0, 6);

  const days = daysBetween(dateRange.from, dateRange.to);
  const coverage = getForecastCoverage(dateRange);
  const hasClimateData = coverage.climateDays > 0;

  return (
    <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-12 md:py-16">
      <div className="mb-8">
        <h2 className="text-2xl md:text-3xl font-bold text-slate-900">
          Best spots for {formatDateRange(dateRange.from, dateRange.to)}
        </h2>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 mt-2">
          <p className="text-sm text-slate-500">
            {days} day{days !== 1 ? "s" : ""}
            {departureAirport
              ? " · Ranked by best wind for your buck"
              : hasLocation ? " · Ranked by wind + proximity" : " · Ranked by wind quality"}
          </p>
          {departureAirport && (
            <span className="inline-flex items-center gap-1 text-sm text-kite-600">
              <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M3.055 11H5a2 2 0 012 2v1a2 2 0 002 2 2 2 0 012 2v2.945M8 3.935V5.5A2.5 2.5 0 0010.5 8h.5a2 2 0 012 2 2 2 0 104 0 2 2 0 012-2h1.064M15 20.488V18a2 2 0 012-2h3.064" />
              </svg>
              from {departureAirport.iata}
              {pricesLoading ? (
                <span className="text-kite-400 animate-pulse"> · fetching prices...</span>
              ) : (
                <span> · click spots for more flights</span>
              )}
            </span>
          )}
          {region && (
            <span className="text-sm text-slate-500">· {region}</span>
          )}
        </div>

        {/* Data source indicator */}
        {hasClimateData && (
          <div className="mt-3 flex items-start gap-2 rounded-lg bg-amber-50 border border-amber-200 p-3">
            <svg className="w-4 h-4 text-amber-500 mt-0.5 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
            </svg>
            <p className="text-xs text-amber-700">
              <strong>{coverage.forecastDays} day{coverage.forecastDays !== 1 ? "s" : ""}</strong> use live forecast data.{" "}
              <strong>{coverage.climateDays} day{coverage.climateDays !== 1 ? "s" : ""}</strong> use seasonal climate averages (less precise).
              Wind data is most accurate within 16 days.
            </p>
          </div>
        )}
      </div>

      {loading ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
          {Array.from({ length: 6 }).map((_, i) => (
            <SpotCardSkeleton key={i} />
          ))}
        </div>
      ) : results.length === 0 ? (
        <div className="text-center py-12">
          <p className="text-slate-500">No spots found for this search. Try a different date range or region.</p>
        </div>
      ) : (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
            {displayed.map((ranked, i) => (
              <SpotResultCard
                key={ranked.spot.id}
                ranked={ranked}
                rank={i + 1}
                departureAirport={departureAirport}
                dateRange={dateRange}
              />
            ))}
          </div>

          {!showAll && results.length > 6 && (
            <div className="text-center mt-8">
              <button
                onClick={() => setShowAll(true)}
                className="px-6 py-2.5 rounded-xl border border-slate-200 text-sm font-medium text-slate-600 hover:border-kite-400 hover:text-kite-600 transition-colors"
              >
                Show all {results.length} spots
              </button>
            </div>
          )}
        </>
      )}
    </section>
  );
}
