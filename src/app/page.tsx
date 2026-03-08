"use client";

import { useState, useMemo, useCallback } from "react";
import { RankedSpot, DateRange, Airport, TripWindow, FlexibleHorizon, TripDuration } from "@/types";
import { KITE_SPOTS, REGIONS } from "@/lib/spots-data";
import { rankSpots, rankSpotsForDateRange } from "@/lib/scoring";
import { discoverBestWindows } from "@/lib/discovery";
import { fetchFlightPrices } from "@/lib/fetch-flight-prices";
import { normalizeFlightPrices, computeRoiScore, getValueLabel } from "@/lib/utils";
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

  // Price fetching state
  const [pricesLoading, setPricesLoading] = useState(false);

  // Attach flight prices + ROI scores to ranked spots
  const enrichWithROI = useCallback(
    (results: RankedSpot[], prices: { spotId: string; price: number | undefined; currency: string }[]): RankedSpot[] => {
      const priceMap = new Map(prices.map((p) => [p.spotId, p]));
      const priceValues = results.map((r) => priceMap.get(r.spot.id)?.price);
      const flightScores = normalizeFlightPrices(priceValues);

      return results.map((r, i) => {
        const priceInfo = priceMap.get(r.spot.id);
        const roiScore = computeRoiScore(r.windScore, flightScores[i], r.proximityScore);
        const valueLabel = priceInfo?.price !== undefined ? getValueLabel(roiScore) : "No flights" as const;
        return {
          ...r,
          flightPrice: priceInfo?.price,
          flightCurrency: priceInfo?.currency,
          roiScore,
          valueLabel,
        };
      }).sort((a, b) => (b.roiScore ?? 0) - (a.roiScore ?? 0));
    },
    []
  );

  // Attach flight prices + ROI scores to trip windows
  const enrichWindowsWithROI = useCallback(
    (windows: TripWindow[], prices: { spotId: string; price: number | undefined; currency: string }[]): TripWindow[] => {
      const priceMap = new Map(prices.map((p) => [p.spotId, p]));
      const priceValues = windows.map((w) => priceMap.get(w.spot.id)?.price);
      const flightScores = normalizeFlightPrices(priceValues);

      return windows.map((w, i) => {
        const priceInfo = priceMap.get(w.spot.id);
        const roiScore = computeRoiScore(w.windScore, flightScores[i], 50); // no proximity for flexible
        const valueLabel = priceInfo?.price !== undefined ? getValueLabel(roiScore) : "No flights" as const;
        return {
          ...w,
          flightPrice: priceInfo?.price,
          flightCurrency: priceInfo?.currency,
          roiScore,
          valueLabel,
        };
      }).sort((a, b) => (b.roiScore ?? 0) - (a.roiScore ?? 0));
    },
    []
  );

  // Top 3 spots right now
  const heroSpots = useMemo(() => {
    if (!forecasts) return [];
    return rankSpots(KITE_SPOTS, forecasts, null, location).slice(0, 3);
  }, [forecasts, location]);

  // Auto-fetch flight prices for specific search results
  async function fetchPricesForResults(
    results: RankedSpot[],
    airport: Airport,
    dateRange: DateRange
  ) {
    setPricesLoading(true);
    try {
      const destinations = results.map((r) => ({
        spotId: r.spot.id,
        airportCode: r.spot.nearestAirport,
      }));
      // Deduplicate by airport code (multiple spots may share an airport)
      const uniqueDests = Array.from(
        new Map(destinations.map((d) => [d.airportCode, d])).values()
      );

      const prices = await fetchFlightPrices(
        airport.iata,
        uniqueDests,
        dateRange.from.toISOString().split("T")[0],
        dateRange.to.toISOString().split("T")[0]
      );

      // Map prices back to all spots (including those sharing an airport)
      const priceByAirport = new Map(prices.map((p) => [p.destination, p]));
      const allPrices = results.map((r) => {
        const p = priceByAirport.get(r.spot.nearestAirport);
        return { spotId: r.spot.id, price: p?.price, currency: p?.currency ?? "EUR" };
      });

      const enriched = enrichWithROI(results, allPrices);
      setSearchResults(enriched);
    } catch {
      // Prices failed — keep wind-only ranking
    } finally {
      setPricesLoading(false);
    }
  }

  // Auto-fetch flight prices for flexible search windows
  async function fetchPricesForWindows(
    windows: TripWindow[],
    airport: Airport
  ) {
    setPricesLoading(true);
    try {
      // For flexible mode, each window has its own dates — fetch per window
      // But deduplicate: same spot+airport on same dates
      const uniqueKeys = new Map<string, { spotId: string; airportCode: string; dep: string; ret: string }>();
      for (const w of windows) {
        const key = `${w.spot.nearestAirport}-${w.startDate.toISOString().split("T")[0]}-${w.endDate.toISOString().split("T")[0]}`;
        if (!uniqueKeys.has(key)) {
          uniqueKeys.set(key, {
            spotId: w.spot.id,
            airportCode: w.spot.nearestAirport,
            dep: w.startDate.toISOString().split("T")[0],
            ret: w.endDate.toISOString().split("T")[0],
          });
        }
      }

      // For flexible we batch-fetch using the first window's dates as representative
      // (since windows span different dates, we use per-spot best window dates)
      const destinations = windows.map((w) => ({
        spotId: w.spot.id,
        airportCode: w.spot.nearestAirport,
      }));
      const uniqueDests = Array.from(
        new Map(destinations.map((d) => [d.airportCode, d])).values()
      );

      // Use the first window's dates for each unique airport (approximation)
      const datesByAirport = new Map<string, { dep: string; ret: string }>();
      for (const w of windows) {
        if (!datesByAirport.has(w.spot.nearestAirport)) {
          datesByAirport.set(w.spot.nearestAirport, {
            dep: w.startDate.toISOString().split("T")[0],
            ret: w.endDate.toISOString().split("T")[0],
          });
        }
      }

      const prices = await fetchFlightPrices(
        airport.iata,
        uniqueDests,
        // Use the first window dates as default — the fetcher will use these
        windows[0]?.startDate.toISOString().split("T")[0] ?? "",
        windows[0]?.endDate.toISOString().split("T")[0] ?? ""
      );

      const priceByAirport = new Map(prices.map((p) => [p.destination, p]));
      const allPrices = windows.map((w) => {
        const p = priceByAirport.get(w.spot.nearestAirport);
        return { spotId: w.spot.id, price: p?.price, currency: p?.currency ?? "EUR" };
      });

      const enriched = enrichWindowsWithROI(windows, allPrices);
      setFlexibleWindows(enriched);
    } catch {
      // Prices failed — keep wind-only ranking
    } finally {
      setPricesLoading(false);
    }
  }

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

      // Auto-fetch flight prices if departure airport is set
      if (params.departureAirport) {
        fetchPricesForResults(results, params.departureAirport, params.dateRange);
      }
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

      // Auto-fetch flight prices if departure airport is set
      if (params.departureAirport && windows.length > 0) {
        fetchPricesForWindows(windows, params.departureAirport);
      }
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
          pricesLoading={pricesLoading}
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
          pricesLoading={pricesLoading}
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
