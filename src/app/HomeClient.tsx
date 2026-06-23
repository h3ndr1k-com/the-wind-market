"use client";

import { useEffect, useMemo } from "react";
import dynamic from "next/dynamic";
import { useSearchParams } from "next/navigation";
import { KiteSpot, RankedSpot } from "@/types";
import { rankSpotsForWindow, rankSpotsByClimatology } from "@/lib/scoring";
import { findNearestAirport } from "@/lib/utils";
import { useSportMode } from "@/components/providers/sport-mode-provider";
import { useWindData } from "@/hooks/useWindData";
import { useGeolocation } from "@/hooks/useGeolocation";
import { useOriginAirport } from "@/hooks/useOriginAirport";
import { TopNav } from "@/components/layout/top-nav";
import { BottomNav } from "@/components/layout/bottom-nav";
import { Footer } from "@/components/layout/footer";
import { HeroSection } from "@/components/home/hero-section";
import { TrendingSpots } from "@/components/home/trending-spots";
import { PriceRegistryProvider } from "@/contexts/price-registry";

// SilkBackground runs a canvas + requestAnimationFrame loop that competes with
// LCP rasterization on mobile. Lazy-loaded with ssr:false so it never blocks
// first paint — atmospheric background fades in after the hero is on-screen.
const SilkBackground = dynamic(
  () => import("@/components/ui/silk-background").then((m) => m.SilkBackground),
  { ssr: false, loading: () => null },
);

// ClimatologyExplorer pulls in Leaflet (~80KB) via ClimatologyMap. It lives
// below the fold — defer until the home shell + Trending row are hydrated.
const ClimatologyExplorer = dynamic(
  () => import("@/components/home/climatology-explorer").then((m) => m.ClimatologyExplorer),
  { ssr: false, loading: () => null },
);

interface HomeClientProps {
  spots: KiteSpot[];
}

// TrendingSpots renders the top 20. Fetching 50 wasted ~1.2s on cold cache
// (extra batches × 200ms throttle in /api/wind), and 20 is plenty for a
// horizontally-scrolled row.
const TOP_N_LIVE = 20;

export function HomeClient({ spots }: HomeClientProps) {
  const { location, error: geoError, requestLocation } = useGeolocation();
  const { sportMode } = useSportMode();
  const { origin, setOrigin } = useOriginAirport();
  const searchParams = useSearchParams();
  const departStr = searchParams.get("depart") ?? null;
  const returnStr = searchParams.get("return") ?? null;

  // Geo-fallback origin: when the user hasn't set a departure airport, guess
  // the nearest one from browser geolocation (already read for ranking) so
  // Trending Spots can still price flights for first-time visitors. Prompt
  // once on mount only when there's neither an explicit origin nor a cached
  // location; denial leaves geoOrigin null → the "set your airport" nudge.
  useEffect(() => {
    if (!origin && !location) requestLocation();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const geoOrigin = useMemo(
    () => (location ? findNearestAirport(location.lat, location.lon).code : null),
    [location],
  );

  // When the user lands on the homepage without explicit dates, default to a
  // 7-day trip starting today+30. Mirrors DealsClient's FLEX_DEFAULT_*: Duffel
  // live-token coverage is thin <14 days out, reliable at +30, and the lead
  // time matches typical kite-trip planning. Without this default the per-row
  // useFlightPrice short-circuits on `!depart` and every chip renders "—".
  const effectiveDepart = useMemo(() => {
    if (departStr) return departStr;
    const d = new Date();
    d.setHours(0, 0, 0, 0);
    d.setDate(d.getDate() + 30);
    return d.toISOString().slice(0, 10);
  }, [departStr]);

  const effectiveReturn = useMemo(() => {
    if (returnStr) return returnStr;
    const d = new Date();
    d.setHours(0, 0, 0, 0);
    d.setDate(d.getDate() + 37);
    return d.toISOString().slice(0, 10);
  }, [returnStr]);

  // Pick the month to rank for: effective depart so climatology rank matches
  // the trip we're pricing (default = next month, not current).
  const targetMonth = useMemo(() => {
    const d = new Date(effectiveDepart);
    if (!isNaN(d.getTime())) return d.getMonth() + 1;
    return new Date().getMonth() + 1;
  }, [effectiveDepart]);

  // Climatology rank — instant, sync, zero API calls. Used as the homepage's
  // first paint and as the candidate pool for the live forecast fetch.
  const climatologyRanked = useMemo(
    () => rankSpotsByClimatology(spots, targetMonth, sportMode),
    [spots, targetMonth, sportMode],
  );

  const topIds = useMemo(
    () => climatologyRanked.slice(0, TOP_N_LIVE).map((s) => s.id),
    [climatologyRanked],
  );

  const { forecasts, error } = useWindData(topIds);

  // RankedSpot[] that TrendingSpots consumes (wind-wrapped shape).
  // Empty until live forecasts arrive (skeleton renders).
  // Uses rankSpotsForWindow over a 14-day horizon (Open-Meteo's full window)
  // Two-phase ranked list:
  //   Phase 1 (instant): synthetic RankedSpots built from meanWindKtsByMonth
  //     so TrendingSpots renders immediately without waiting for the network.
  //     calculateWindValueScore falls back to windSpeedToStars when
  //     kiteableDaysPct is undefined, so the stars are reasonable estimates.
  //   Phase 2 (live): once /api/wind resolves, rankSpotsForWindow replaces
  //     the estimates with real kiteableDaysPct / forecast data.
  const rankedSpots = useMemo<RankedSpot[]>(() => {
    const idx = targetMonth - 1;
    if (!forecasts) {
      // Phase 1 — climatology estimates, no API call needed.
      return climatologyRanked.slice(0, TOP_N_LIVE).map((spot) => ({
        spot,
        windScore: spot.kiteableHoursByMonth?.[idx] ?? 0,
        proximityScore: 0,
        compositeScore: spot.kiteableHoursByMonth?.[idx] ?? 0,
        avgWindSpeedKts: spot.meanWindKtsByMonth?.[idx] ?? 0,
        peakWindSpeedKts: (spot.meanWindKtsByMonth?.[idx] ?? 0) * 1.35,
        dominantDirection: 225,
        forecast: [],
      }));
    }
    // Phase 2 — live forecast. kiteableDaysPct + real wind scores.
    const top = climatologyRanked.slice(0, TOP_N_LIVE);
    const now = new Date();
    const end = new Date(now);
    end.setDate(end.getDate() + 14);
    return rankSpotsForWindow(top, forecasts, now, end, location, 15, sportMode);
  }, [climatologyRanked, forecasts, location, sportMode, targetMonth]);

  const trendingSpots = rankedSpots.slice(0, 20);

  // Hold the Trending row on its skeleton until the data that determines the
  // final card order is settled — live wind in, AND the priced origin resolved.
  // attemptingGeo = "no explicit origin and the geo prompt is still pending"
  // (not yet granted, denied, or errored). Holding through it prevents a
  // wind-only flash that would snap back to the skeleton when geolocation lands
  // and prices start loading. TrendingSpots ANDs in its own price-loading wait.
  const attemptingGeo = !origin && !location && !geoError;
  const trendingLoading = !forecasts || attemptingGeo;

  return (
    <PriceRegistryProvider>
      {/* Fixed silk backdrop — covers the viewport so it stays as the
          atmospheric background across the whole homepage as the user
          scrolls. Sized to viewport (not page content) to keep the canvas
          render cost bounded. */}
      <div className="fixed inset-0 z-0 pointer-events-none">
        <SilkBackground className="absolute inset-0 w-full h-full pointer-events-none opacity-40" />
      </div>

      <TopNav />

      <main className="pt-24 pb-32 relative z-10">
        <HeroSection spots={spots} origin={origin} onOriginChange={setOrigin} />

        {error && (
          <div className="px-6 md:px-12 mb-8">
            <div className="rounded-xl bg-error-container/20 border border-error/30 p-4 text-sm text-error">
              Failed to load wind data. Please try refreshing the page.
            </div>
          </div>
        )}

        <TrendingSpots
          spots={trendingSpots}
          loading={trendingLoading}
          origin={origin}
          geoOrigin={geoOrigin}
          depart={effectiveDepart}
          returnDate={effectiveReturn}
        />
        <ClimatologyExplorer spots={spots} />
      </main>

      <Footer />
      <BottomNav />
    </PriceRegistryProvider>
  );
}
