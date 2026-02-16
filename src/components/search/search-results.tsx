"use client";

import { useState } from "react";
import { RankedSpot } from "@/types";
import { formatDate } from "@/lib/utils";
import { SpotCard } from "@/components/spots/spot-card";
import { SpotCardSkeleton } from "@/components/ui/loading-skeleton";

interface SearchResultsProps {
  results: RankedSpot[];
  loading: boolean;
  searchDate: Date;
  hasLocation: boolean;
}

export function SearchResults({
  results,
  loading,
  searchDate,
  hasLocation,
}: SearchResultsProps) {
  const [showAll, setShowAll] = useState(false);
  const displayed = showAll ? results : results.slice(0, 6);

  return (
    <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-12 md:py-16">
      <div className="mb-8">
        <h2 className="text-2xl md:text-3xl font-bold text-slate-900">
          Best spots for {formatDate(searchDate)}
        </h2>
        <p className="text-sm text-slate-500 mt-1">
          {hasLocation
            ? "Ranked by wind quality + proximity to you"
            : "Ranked by wind quality"}
        </p>
      </div>

      {loading ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
          {Array.from({ length: 6 }).map((_, i) => (
            <SpotCardSkeleton key={i} />
          ))}
        </div>
      ) : results.length === 0 ? (
        <div className="text-center py-12">
          <p className="text-slate-500">No wind data available for this date.</p>
        </div>
      ) : (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
            {displayed.map((ranked, i) => (
              <SpotCard key={ranked.spot.id} ranked={ranked} rank={i + 1} />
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
