"use client";

import { useState, useMemo } from "react";
import { RankedSpot, DateRange, Airport } from "@/types";
import { KITE_SPOTS, REGIONS } from "@/lib/spots-data";
import { rankSpots, rankSpotsForDateRange } from "@/lib/scoring";
import { useWindData } from "@/hooks/useWindData";
import { useGeolocation } from "@/hooks/useGeolocation";
import { HeroBanner } from "@/components/hero/hero-banner";
import { SearchBar } from "@/components/search/search-bar";
import { SearchResults } from "@/components/search/search-results";
import { DestinationBrowser } from "@/components/spots/destination-browser";

export default function HomePage() {
  const { forecasts, loading, error } = useWindData();
  const { location, requestLocation, loading: locationLoading } = useGeolocation();

  // Search state
  const [searchDateRange, setSearchDateRange] = useState<DateRange | null>(null);
  const [searchResults, setSearchResults] = useState<RankedSpot[] | null>(null);
  const [searchAirport, setSearchAirport] = useState<Airport | undefined>();
  const [searchRegion, setSearchRegion] = useState<string | undefined>();

  // Top 3 spots right now
  const heroSpots = useMemo(() => {
    if (!forecasts) return [];
    return rankSpots(KITE_SPOTS, forecasts, null, location).slice(0, 3);
  }, [forecasts, location]);

  // Handle date range search
  function handleSearch(filters: {
    dateRange: DateRange;
    departureAirport?: Airport;
    region?: string;
  }) {
    setSearchDateRange(filters.dateRange);
    setSearchAirport(filters.departureAirport);
    setSearchRegion(filters.region);

    if (!forecasts) return;

    // Filter spots by region if specified
    let spotsToRank = KITE_SPOTS;
    if (filters.region) {
      const countries = REGIONS[filters.region] || [];
      spotsToRank = KITE_SPOTS.filter((s) => countries.includes(s.country));
    }

    // Use departure airport location for proximity scoring if available
    const proximityLocation = filters.departureAirport
      ? { lat: filters.departureAirport.lat, lon: filters.departureAirport.lon }
      : location;

    const results = rankSpotsForDateRange(
      spotsToRank,
      forecasts,
      filters.dateRange,
      proximityLocation
    );
    setSearchResults(results);
  }

  return (
    <main className="min-h-screen bg-white">
      {/* Hero with top 3 spots */}
      <HeroBanner spots={heroSpots} loading={loading} />

      {/* Search bar (overlaps hero bottom) */}
      <SearchBar
        onSearch={handleSearch}
        onLocationToggle={requestLocation}
        userLocation={location}
        locationLoading={locationLoading}
      />

      {/* Error state */}
      {error && (
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
          <div className="rounded-xl bg-red-50 border border-red-200 p-4 text-sm text-red-700">
            Failed to load wind data. Please try refreshing the page.
          </div>
        </div>
      )}

      {/* Search results (shown after searching) */}
      {searchResults && searchDateRange && (
        <SearchResults
          results={searchResults}
          loading={false}
          dateRange={searchDateRange}
          hasLocation={!!location || !!searchAirport}
          departureAirport={searchAirport}
          region={searchRegion}
        />
      )}

      {/* Destination browser (always visible) */}
      <DestinationBrowser spots={KITE_SPOTS} forecasts={forecasts} />

      {/* Footer */}
      <footer className="border-t border-slate-100 py-8">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 text-center">
          <p className="text-sm text-slate-400">
            Wind data from Open-Meteo · Climate averages for extended forecasts · Updated every 30 minutes
          </p>
        </div>
      </footer>
    </main>
  );
}
