"use client";

import { useState, useMemo } from "react";
import { RankedSpot } from "@/types";
import { KITE_SPOTS } from "@/lib/spots-data";
import { rankSpots } from "@/lib/scoring";
import { useWindData } from "@/hooks/useWindData";
import { useGeolocation } from "@/hooks/useGeolocation";
import { HeroBanner } from "@/components/hero/hero-banner";
import { SearchBar } from "@/components/search/search-bar";
import { SearchResults } from "@/components/search/search-results";
import { DestinationBrowser } from "@/components/spots/destination-browser";

export default function HomePage() {
  const { forecasts, loading, error } = useWindData();
  const { location, requestLocation, loading: locationLoading } = useGeolocation();
  const [searchDate, setSearchDate] = useState<Date | null>(null);
  const [searchResults, setSearchResults] = useState<RankedSpot[] | null>(null);

  // Top 3 spots right now
  const heroSpots = useMemo(() => {
    if (!forecasts) return [];
    return rankSpots(KITE_SPOTS, forecasts, null, location).slice(0, 3);
  }, [forecasts, location]);

  // Handle date search
  function handleSearch(date: Date) {
    setSearchDate(date);
    if (!forecasts) return;
    const results = rankSpots(KITE_SPOTS, forecasts, date, location);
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
      {searchResults && searchDate && (
        <SearchResults
          results={searchResults}
          loading={false}
          searchDate={searchDate}
          hasLocation={!!location}
        />
      )}

      {/* Destination browser */}
      <DestinationBrowser spots={KITE_SPOTS} forecasts={forecasts} />

      {/* Footer */}
      <footer className="border-t border-slate-100 py-8">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 text-center">
          <p className="text-sm text-slate-400">
            Wind data from Open-Meteo. Updated every 30 minutes.
          </p>
        </div>
      </footer>
    </main>
  );
}
