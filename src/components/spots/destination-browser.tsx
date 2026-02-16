"use client";

import { useState, useMemo } from "react";
import { KiteSpot, HourlyWind, RankedSpot } from "@/types";
import { REGIONS } from "@/lib/spots-data";
import { rankSpots } from "@/lib/scoring";
import { SpotCard } from "./spot-card";
import { SpotCardSkeleton } from "@/components/ui/loading-skeleton";

interface DestinationBrowserProps {
  spots: KiteSpot[];
  forecasts: Map<string, HourlyWind[]> | null;
}

const ALL_REGIONS = ["All", ...Object.keys(REGIONS)];

export function DestinationBrowser({ spots, forecasts }: DestinationBrowserProps) {
  const [activeRegion, setActiveRegion] = useState("All");
  const [showAll, setShowAll] = useState(false);

  const filteredSpots = useMemo(() => {
    if (activeRegion === "All") return spots;
    const countries = REGIONS[activeRegion] || [];
    return spots.filter((s) => countries.includes(s.country));
  }, [spots, activeRegion]);

  const rankedSpots: RankedSpot[] = useMemo(() => {
    if (!forecasts) return [];
    return rankSpots(filteredSpots, forecasts, null, null);
  }, [filteredSpots, forecasts]);

  const displayed = showAll ? rankedSpots : rankedSpots.slice(0, 6);

  return (
    <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-12 md:py-20">
      <div className="mb-8">
        <h2 className="text-2xl md:text-3xl font-bold text-slate-900">
          Explore Kite Destinations
        </h2>
        <p className="text-sm text-slate-500 mt-1">
          Browse spots by region, ranked by current wind conditions
        </p>
      </div>

      {/* Region tabs */}
      <div className="flex gap-2 overflow-x-auto pb-4 mb-6 -mx-4 px-4 sm:mx-0 sm:px-0">
        {ALL_REGIONS.map((region) => (
          <button
            key={region}
            onClick={() => {
              setActiveRegion(region);
              setShowAll(false);
            }}
            className={`px-4 py-2 rounded-full text-sm font-medium whitespace-nowrap transition-colors ${
              activeRegion === region
                ? "bg-kite-500 text-white"
                : "bg-slate-100 text-slate-600 hover:bg-slate-200"
            }`}
          >
            {region}
          </button>
        ))}
      </div>

      {/* Spot grid */}
      {!forecasts ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
          {Array.from({ length: 6 }).map((_, i) => (
            <SpotCardSkeleton key={i} />
          ))}
        </div>
      ) : rankedSpots.length === 0 ? (
        <div className="text-center py-12">
          <p className="text-slate-500">No spots found for this region.</p>
        </div>
      ) : (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
            {displayed.map((ranked, i) => (
              <SpotCard key={ranked.spot.id} ranked={ranked} rank={i + 1} />
            ))}
          </div>

          {!showAll && rankedSpots.length > 6 && (
            <div className="text-center mt-8">
              <button
                onClick={() => setShowAll(true)}
                className="px-6 py-2.5 rounded-xl border border-slate-200 text-sm font-medium text-slate-600 hover:border-kite-400 hover:text-kite-600 transition-colors"
              >
                See more destinations ({rankedSpots.length - 6} more)
              </button>
            </div>
          )}
        </>
      )}
    </section>
  );
}
