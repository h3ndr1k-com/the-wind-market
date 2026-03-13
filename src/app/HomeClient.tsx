"use client";

import { useState, useMemo } from "react";
import { KiteSpot, RankedSpot, SixMonthOpportunity } from "@/types";
import { rankSpots, rankSpotsForSixMonths } from "@/lib/scoring";
import { useWindData } from "@/hooks/useWindData";
import { HeroBanner } from "@/components/hero/hero-banner";
import { SearchBar } from "@/components/search/search-bar";
import { SearchResults } from "@/components/search/search-results";
import { DestinationBrowser } from "@/components/spots/destination-browser";
import { SixMonthResults } from "@/components/search/SixMonthResults";

interface HomeClientProps {
  spots: KiteSpot[];
}

export function HomeClient({ spots }: HomeClientProps) {
  const { forecasts, loading, error } = useWindData();
  const location = null;
  const [searchDate, setSearchDate] = useState<Date | null>(null);
  const [searchResults, setSearchResults] = useState<RankedSpot[] | null>(null);
  const [sixMonthOpportunities, setSixMonthOpportunities] = useState<SixMonthOpportunity[] | null>(null);

  // Top 3 spots right now
  const heroSpots = useMemo(() => {
    if (!forecasts) return [];
    return rankSpots(spots, forecasts, null, location).slice(0, 3);
  }, [spots, forecasts, location]);

  // Handle date search (Flow 2)
  function handleSearch(date: Date) {
    setSearchDate(date);
    setSixMonthOpportunities(null);
    if (!forecasts) return;
    const results = rankSpots(spots, forecasts, date, location);
    setSearchResults(results);
  }

  // Handle 6-month search (Flow 3)
  function handleSixMonthsSearch() {
    setSearchDate(null);
    setSearchResults(null);
    const opportunities = rankSpotsForSixMonths(spots, location);
    setSixMonthOpportunities(opportunities);
  }

  const showSixMonths = !!sixMonthOpportunities;
  const showDateResults = !showSixMonths && !!searchResults && !!searchDate;

  return (
    <main className="min-h-screen bg-white">
      {/* Hero with top 3 spots */}
      <HeroBanner spots={heroSpots} loading={loading} />

      {/* Search bar (overlaps hero bottom) */}
      <SearchBar
        onSearch={handleSearch}
        onLocationToggle={() => {}}
        userLocation={null}
        locationLoading={false}
        onSixMonthsSearch={handleSixMonthsSearch}
      />

      {/* Error state */}
      {error && (
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
          <div className="rounded-xl bg-red-50 border border-red-200 p-4 text-sm text-red-700">
            Failed to load wind data. Please try refreshing the page.
          </div>
        </div>
      )}

      {/* Flow 2 — date-based search results */}
      {showDateResults && (
        <SearchResults
          results={searchResults!}
          loading={false}
          searchDate={searchDate!}
          hasLocation={!!location}
        />
      )}

      {/* Flow 3 — 6-month opportunities */}
      {showSixMonths && (
        <SixMonthResults opportunities={sixMonthOpportunities!} />
      )}

      {/* Destination browser (always visible when no active search) */}
      {!showDateResults && !showSixMonths && (
        <DestinationBrowser spots={spots} forecasts={forecasts} />
      )}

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
