"use client";

import { useState } from "react";
import { RankedSpot } from "@/types";
import { formatDate } from "@/lib/utils";
import { SpotDealCard } from "@/components/spots/spot-deal-card";
import { SpotCardSkeleton } from "@/components/ui/loading-skeleton";
import { useProfile } from "@/hooks/useProfile";

type FilterTab = "windValue" | "windOnly" | "bestPrice" | "nearest";

function toIsoDate(d: Date): string {
  return d.toISOString().slice(0, 10);
}

const FILTER_TABS: { key: FilterTab; label: string }[] = [
  { key: "windValue", label: "Wind Value" },
  { key: "windOnly", label: "Wind Only" },
  { key: "bestPrice", label: "Best Price" },
  { key: "nearest", label: "Nearest" },
];

interface SearchResultsProps {
  results: RankedSpot[];
  loading: boolean;
  searchDate: Date;
  returnDate?: Date;
  hasLocation: boolean;
}

export function SearchResults({
  results,
  loading,
  searchDate,
  returnDate,
  hasLocation,
}: SearchResultsProps) {
  const [showAll, setShowAll] = useState(false);
  const [activeFilter, setActiveFilter] = useState<FilterTab>("windValue");
  const displayed = showAll ? results : results.slice(0, 6);
  const { profile } = useProfile();

  const dateLabel = returnDate
    ? `${formatDate(searchDate)} — ${formatDate(returnDate)}`
    : formatDate(searchDate);

  const departIso = toIsoDate(searchDate);
  const returnIso = returnDate ? toIsoDate(returnDate) : null;
  const tripDays =
    returnIso && departIso
      ? Math.max(
          1,
          Math.round(
            (new Date(returnIso).getTime() - new Date(departIso).getTime()) /
              (1000 * 60 * 60 * 24)
          )
        )
      : 7;
  const origin = profile.homeAirport?.toUpperCase() ?? "";

  return (
    <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-12 md:py-16">
      <div className="mb-8 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl md:text-3xl font-bold text-on-surface">
            Best spots for {dateLabel}
          </h2>
          <p className="text-sm text-on-surface-variant mt-1">
            {hasLocation
              ? "Ranked by wind quality + proximity to you"
              : "Ranked by wind quality"}
          </p>
        </div>
      </div>

      {/* Filter tabs */}
      <div className="flex gap-2 mb-8 overflow-x-auto pb-1">
        {FILTER_TABS.map((tab) => (
          <button
            key={tab.key}
            onClick={() => setActiveFilter(tab.key)}
            className={`px-4 py-2 rounded-lg text-sm font-medium whitespace-nowrap transition-colors ${
              activeFilter === tab.key
                ? "bg-kite-500 text-white shadow-sm"
                : "bg-surface-container text-on-surface-variant hover:bg-surface-container-high"
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {loading ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
          {Array.from({ length: 6 }).map((_, i) => (
            <SpotCardSkeleton key={i} />
          ))}
        </div>
      ) : results.length === 0 ? (
        <div className="text-center py-12">
          <p className="text-on-surface-variant">No wind data available for this date.</p>
        </div>
      ) : (
        <>
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {displayed.map((ranked, i) => (
              <SpotDealCard
                key={ranked.spot.id}
                ranked={ranked}
                rank={i + 1}
                tripDays={tripDays}
                origin={origin}
                depart={departIso}
                returnDate={returnIso}
              />
            ))}
          </div>

          {!showAll && results.length > 6 && (
            <div className="text-center mt-8">
              <button
                onClick={() => setShowAll(true)}
                className="px-6 py-2.5 rounded-xl border border-outline text-sm font-medium text-on-surface-variant hover:border-kite-400 hover:text-kite-600 transition-colors"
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
