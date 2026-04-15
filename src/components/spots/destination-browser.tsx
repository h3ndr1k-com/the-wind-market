"use client";

import { useState, useMemo } from "react";
import { KiteSpot, KiteLocation, HourlyWind, RankedLocation } from "@/types";
import { KITE_LOCATIONS } from "@/lib/spots-data";
import { COUNTRY_TO_REGION, regionForCountry } from "@/lib/regions";
import { rankLocations } from "@/lib/scoring";
import { useSportMode } from "@/components/providers/sport-mode-provider";
import { LocationCard } from "@/components/locations/location-card";
import { SpotCardSkeleton } from "@/components/ui/loading-skeleton";

interface DestinationBrowserProps {
  spots: KiteSpot[];
  forecasts: Map<string, HourlyWind[]> | null;
}

// Build the region list dynamically from the country → region map so adding
// a country to regions.ts automatically makes its region filterable here.
const ALL_REGIONS = [
  "All",
  ...Array.from(new Set(Object.values(COUNTRY_TO_REGION))).sort(),
];

export function DestinationBrowser({ spots, forecasts }: DestinationBrowserProps) {
  const [activeRegion, setActiveRegion] = useState("All");
  const [showAll, setShowAll] = useState(false);

  // Build spots-by-location map
  const spotsByLocation = useMemo(() => {
    const map = new Map<string, KiteSpot[]>();
    for (const spot of spots) {
      const existing = map.get(spot.locationSlug) || [];
      existing.push(spot);
      map.set(spot.locationSlug, existing);
    }
    return map;
  }, [spots]);

  // Filter locations by region
  const filteredLocations = useMemo(() => {
    if (activeRegion === "All") return KITE_LOCATIONS;
    return KITE_LOCATIONS.filter((l) => regionForCountry(l.country) === activeRegion);
  }, [activeRegion]);

  const { sportMode } = useSportMode();

  // Rank locations by best child spot's wind
  const rankedLocations: RankedLocation[] = useMemo(() => {
    if (!forecasts) return [];
    return rankLocations(filteredLocations, spotsByLocation, forecasts, null, null, sportMode);
  }, [filteredLocations, spotsByLocation, forecasts, sportMode]);

  const displayed = showAll ? rankedLocations : rankedLocations.slice(0, 6);

  return (
    <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-12 md:py-20">
      <div className="mb-8">
        <h2 className="text-2xl md:text-3xl font-bold text-on-surface">
          Explore Destinations
        </h2>
        <p className="text-sm text-on-surface-variant mt-1">
          Browse destinations by region, ranked by current wind conditions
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
                : "bg-surface-container text-on-surface-variant hover:bg-surface-container-high"
            }`}
          >
            {region}
          </button>
        ))}
      </div>

      {/* Location grid */}
      {!forecasts ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
          {Array.from({ length: 6 }).map((_, i) => (
            <SpotCardSkeleton key={i} />
          ))}
        </div>
      ) : rankedLocations.length === 0 ? (
        <div className="text-center py-12">
          <p className="text-on-surface-variant">No destinations found for this region.</p>
        </div>
      ) : (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
            {displayed.map((ranked, i) => (
              <LocationCard key={ranked.location.slug} ranked={ranked} rank={i + 1} />
            ))}
          </div>

          {!showAll && rankedLocations.length > 6 && (
            <div className="text-center mt-8">
              <button
                onClick={() => setShowAll(true)}
                className="px-6 py-2.5 rounded-xl border border-outline text-sm font-medium text-on-surface-variant hover:border-kite-400 hover:text-kite-600 transition-colors"
              >
                See more destinations ({rankedLocations.length - 6} more)
              </button>
            </div>
          )}
        </>
      )}
    </section>
  );
}
