"use client";

import { useMemo } from "react";
import { useSearchParams } from "next/navigation";
import { KiteSpot, RankedSpot } from "@/types";
import { rankSpotsForWindow, rankSpotsByClimatology } from "@/lib/scoring";
import { useSportMode } from "@/components/providers/sport-mode-provider";
import { useWindData } from "@/hooks/useWindData";
import { useGeolocation } from "@/hooks/useGeolocation";
import { useOriginAirport } from "@/hooks/useOriginAirport";
import { TopNav } from "@/components/layout/top-nav";
import { BottomNav } from "@/components/layout/bottom-nav";
import { Footer } from "@/components/layout/footer";
import { HeroSection } from "@/components/home/hero-section";
import { TrendingSpots } from "@/components/home/trending-spots";
import { ClimatologyExplorer } from "@/components/home/climatology-explorer";
import { RoiLeaderboard } from "@/components/home/roi-leaderboard";
import { SilkBackground } from "@/components/ui/silk-background";
import { PriceRegistryProvider } from "@/contexts/price-registry";

interface HomeClientProps {
  spots: KiteSpot[];
}

// TrendingSpots renders the top 20; RoiLeaderboard reuses the same array
// and sorts it differently. 20 is enough for both — the leaderboard never
// shows more than ~10 entries above the fold. Fetching 50 wasted ~1.2s on
// cold cache (extra batches × 200ms throttle in /api/wind).
const TOP_N_LIVE = 20;

export function HomeClient({ spots }: HomeClientProps) {
  const { location } = useGeolocation();
  const { sportMode } = useSportMode();
  const { origin, setOrigin } = useOriginAirport();
  const searchParams = useSearchParams();
  const departStr = searchParams.get("depart") ?? null;
  const returnStr = searchParams.get("return") ?? null;

  // Pick the month to rank for: depart date if present, else current month.
  const targetMonth = useMemo(() => {
    if (departStr) {
      const d = new Date(departStr);
      if (!isNaN(d.getTime())) return d.getMonth() + 1;
    }
    return new Date().getMonth() + 1;
  }, [departStr]);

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

  const { forecasts, loading, error } = useWindData(topIds);

  // RankedSpot[] only — RoiLeaderboard and TrendingSpots both expect the
  // wind-wrapped shape. Empty until live forecasts arrive (skeleton renders).
  // Uses rankSpotsForWindow over a 14-day horizon (Open-Meteo's full window)
  // so kiteableDaysPct flows into the Wind Value score — without it, the
  // function falls back to a wind-speed curve and trending spots can show
  // 5★ while the spot page shows 3.3★ for the same location. Threshold 15 kt
  // matches the spot page default.
  const rankedSpots = useMemo<RankedSpot[]>(() => {
    if (!forecasts) return [];
    const top = climatologyRanked.slice(0, TOP_N_LIVE);
    const now = new Date();
    const end = new Date(now);
    end.setDate(end.getDate() + 14);
    return rankSpotsForWindow(top, forecasts, now, end, location, 15, sportMode);
  }, [climatologyRanked, forecasts, location, sportMode]);

  const trendingSpots = rankedSpots.slice(0, 20);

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
          loading={loading}
          origin={origin}
        />
        <ClimatologyExplorer spots={spots} />
        <RoiLeaderboard
          spots={rankedSpots}
          loading={loading}
          origin={origin}
          depart={departStr}
          returnDate={returnStr}
        />
      </main>

      <Footer />
      <BottomNav />
    </PriceRegistryProvider>
  );
}
