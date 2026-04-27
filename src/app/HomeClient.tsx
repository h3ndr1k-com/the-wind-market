"use client";

import { useMemo } from "react";
import { useSearchParams } from "next/navigation";
import { KiteSpot } from "@/types";
import { rankSpots, rankSpotsByClimatology } from "@/lib/scoring";
import { useSportMode } from "@/components/providers/sport-mode-provider";
import { useWindData } from "@/hooks/useWindData";
import { useGeolocation } from "@/hooks/useGeolocation";
import { useOriginAirport } from "@/hooks/useOriginAirport";
import { TopNav } from "@/components/layout/top-nav";
import { BottomNav } from "@/components/layout/bottom-nav";
import { Footer } from "@/components/layout/footer";
import { HeroSection } from "@/components/home/hero-section";
import { TrendingSpots } from "@/components/home/trending-spots";
import { RoiLeaderboard } from "@/components/home/roi-leaderboard";
import { UpgradeBanner } from "@/components/home/upgrade-banner";

interface HomeClientProps {
  spots: KiteSpot[];
}

const TOP_N_LIVE = 10;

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

  // When live forecasts arrive, re-rank the top N with live data so the
  // "right now" wind drives the trending row. Until then, the climatology
  // ordering stands so the page renders instantly.
  const rankedSpots = useMemo(() => {
    if (!forecasts) return climatologyRanked;
    const top = climatologyRanked.slice(0, TOP_N_LIVE);
    const rest = climatologyRanked.slice(TOP_N_LIVE);
    const liveRanked = rankSpots(top, forecasts, null, location, sportMode).map(
      (r) => r.spot,
    );
    return [...liveRanked, ...rest];
  }, [climatologyRanked, forecasts, location, sportMode]);

  const trendingSpots = rankedSpots.slice(0, 20);

  return (
    <>
      <TopNav />

      <main className="pt-24 pb-32">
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
          depart={departStr}
          returnDate={returnStr}
        />
        <RoiLeaderboard
          spots={rankedSpots}
          loading={loading}
          origin={origin}
          depart={departStr}
          returnDate={returnStr}
        />
        <UpgradeBanner />
      </main>

      <Footer />
      <BottomNav />
    </>
  );
}
