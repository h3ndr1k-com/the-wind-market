"use client";

import { useMemo } from "react";
import { useSearchParams } from "next/navigation";
import { KiteSpot } from "@/types";
import { rankSpots } from "@/lib/scoring";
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

export function HomeClient({ spots }: HomeClientProps) {
  const { forecasts, loading, error } = useWindData();
  const { location } = useGeolocation();
  const { sportMode } = useSportMode();
  const { origin, setOrigin } = useOriginAirport();
  const searchParams = useSearchParams();
  const departStr = searchParams.get("depart") ?? null;
  const returnStr = searchParams.get("return") ?? null;

  const rankedSpots = useMemo(() => {
    if (!forecasts) return [];
    return rankSpots(spots, forecasts, null, location, sportMode);
  }, [spots, forecasts, location, sportMode]);

  const trendingSpots = rankedSpots.slice(0, 6);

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

        <TrendingSpots spots={trendingSpots} loading={loading} />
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
