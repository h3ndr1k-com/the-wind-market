"use client";

import { useState, useMemo } from "react";
import { RankedSpot, DateRange, Airport, TripWindow, FlexibleHorizon, TripDuration } from "@/types";
import { KITE_SPOTS, REGIONS } from "@/lib/spots-data";
import { rankSpots, rankSpotsForDateRange } from "@/lib/scoring";
import { discoverBestWindows } from "@/lib/discovery";
import { useWindData } from "@/hooks/useWindData";
import { useGeolocation } from "@/hooks/useGeolocation";
import { HeroBanner } from "@/components/hero/hero-banner";
import { SearchBar, SearchParams } from "@/components/search/search-bar";
import { SearchResults } from "@/components/search/search-results";
import { FlexibleResults } from "@/components/search/flexible-results";
import { DestinationBrowser } from "@/components/spots/destination-browser";

export default function HomePage() {
  const { forecasts, loading, error } = useWindData();
  const { location, requestLocation, loading: locationLoading } = useGeolocation();

  // Specific search state
  const [searchDateRange, setSearchDateRange] = useState<DateRange | null>(null);
  const [searchResults, setSearchResults] = useState<RankedSpot[] | null>(null);
  const [searchAirport, setSearchAirport] = useState<Airport | undefined>();
  const [searchRegion, setSearchRegion] = useState<string | undefined>();

  // Flexible search state
  const [flexibleWindows, setFlexibleWindows] = useState<TripWindow[] | null>(null);
  const [flexibleHorizon, setFlexibleHorizon] = useState<FlexibleHorizon>(3);
  const [flexibleDuration, setFlexibleDuration] = useState<TripDuration>(14);
  const [flexibleAirport, setFlexibleAirport] = useState<Airport | undefined>();
  const [flexibleRegion, setFlexibleRegion] = useState<string | undefined>();

  // Which mode is currently showing results
  const [activeMode, setActiveMode] = useState<"specific" | "flexible" | null>(null);

  // Top 3 spots right now
  const heroSpots = useMemo(() => {
    if (!forecasts) return [];
    return rankSpots(KITE_SPOTS, forecasts, null, location).slice(0, 3);
  }, [forecasts, location]);

  // Handle search from the unified search bar
  function handleSearch(params: SearchParams) {
    if (params.mode === "specific") {
      // Clear flexible results
      setFlexibleWindows(null);
      setActiveMode("specific");

      setSearchDateRange(params.dateRange);
      setSearchAirport(params.departureAirport);
      setSearchRegion(params.region);

      if (!forecasts) return;

      let spotsToRank = KITE_SPOTS;
      if (params.region) {
        const countries = REGIONS[params.region] || [];
        spotsToRank = KITE_SPOTS.filter((s) => countries.includes(s.country));
      }

      const proximityLocation = params.departureAirport
        ? { lat: params.departureAirport.lat, lon: params.departureAirport.lon }
        : location;

      const results = rankSpotsForDateRange(
        spotsToRank,
        forecasts,
        params.dateRange,
        proximityLocation
      );
      setSearchResults(results);
    } else {
      // Flexible discovery mode
      setSearchResults(null);
      setActiveMode("flexible");

      setFlexibleHorizon(params.horizon);
      setFlexibleDuration(params.tripDuration);
      setFlexibleAirport(params.departureAirport);
      setFlexibleRegion(params.region);

      const regionCountries = params.region ? REGIONS[params.region] : undefined;

      const windows = discoverBestWindows(
        KITE_SPOTS,
        params.horizon,
        params.tripDuration,
        params.region,
        regionCountries
      );
      setFlexibleWindows(windows);
    }
  }

  return (
    <main className="min-h-screen bg-white">
      {/* Hero with top 3 spots */}
      <HeroBanner spots={heroSpots} loading={loading} />

      {/* Search bar */}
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

      {/* Specific date range results */}
      {activeMode === "specific" && searchResults && searchDateRange && (
        <SearchResults
          results={searchResults}
          loading={false}
          dateRange={searchDateRange}
          hasLocation={!!location || !!searchAirport}
          departureAirport={searchAirport}
          region={searchRegion}
        />
      )}

      {/* Flexible discovery results */}
      {activeMode === "flexible" && flexibleWindows && (
        <FlexibleResults
          windows={flexibleWindows}
          loading={false}
          horizon={flexibleHorizon}
          tripDuration={flexibleDuration}
          departureAirport={flexibleAirport}
          region={flexibleRegion}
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
