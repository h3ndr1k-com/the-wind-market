"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { KiteSpot, RankedSpot } from "@/types";
import { rankSpotsByClimatology } from "@/lib/scoring";
import {
  trendingEntriesToRankedSpots,
  type TrendingEntry,
} from "@/lib/trending-snapshot";
import { TRENDING_COUNT } from "@/lib/trending-window";
import { filterFlyToDestinations } from "@/lib/fly-to-spots";
import { useSportMode } from "@/components/providers/sport-mode-provider";
import { useGeolocation } from "@/hooks/useGeolocation";
import { useOriginAirport } from "@/hooks/useOriginAirport";
import { TopNav } from "@/components/layout/top-nav";
import { BottomNav } from "@/components/layout/bottom-nav";
import { Footer } from "@/components/layout/footer";
import { HeroSection } from "@/components/home/hero-section";
import { TrendingSpots } from "@/components/home/trending-spots";
import { PriceRegistryProvider } from "@/contexts/price-registry";
import { AdBannerStrip } from "@/components/ui/ad-banner";
import { activeBanner } from "@/lib/ads-config";

// ClimatologyExplorer pulls in Leaflet (~80KB) via ClimatologyMap. It lives
// below the fold — defer until the home shell + Trending row are hydrated.
const ClimatologyExplorer = dynamic(
  () => import("@/components/home/climatology-explorer").then((m) => m.ClimatologyExplorer),
  { ssr: false, loading: () => null },
);

function LazyClimatologyExplorer({ spots }: { spots: KiteSpot[] }) {
  const markerRef = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const marker = markerRef.current;
    if (!marker || visible) return;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (!entry.isIntersecting) return;
        setVisible(true);
        observer.disconnect();
      },
      { rootMargin: "200px 0px" },
    );
    observer.observe(marker);
    return () => observer.disconnect();
  }, [visible]);

  return (
    <div ref={markerRef} className={visible ? undefined : "min-h-48"}>
      {visible ? <ClimatologyExplorer spots={spots} /> : null}
    </div>
  );
}

interface HomeClientProps {
  spots: KiteSpot[];
  // Weekly precomputed Trending cards for the server's current month. Seeds the
  // Phase-1 row so it's identical to the SSR fallback — instant, no progress
  // bar, no Date-derived divergence. Live wind (Phase 2) refines it in place.
  initialTrending: TrendingEntry[];
  initialMonth: number; // 1-12, the month initialTrending was computed for
}

export function HomeClient({ spots, initialTrending, initialMonth }: HomeClientProps) {
  const { location, requestLocation } = useGeolocation();
  const { sportMode } = useSportMode();
  const { origin, setOrigin } = useOriginAirport();

  // Prefill departure for Find Deals via geolocation; Trending is wind-only.
  useEffect(() => {
    if (!origin && !location) requestLocation();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // The FIXED Trending pool: the full snapshot pool for the server's current
  // month. Deterministic (no Date/random/geo) so it's byte-identical to the
  // SSR HTML. Live wind refines card stars/kts in place.
  // Falls back to current-month climatology only on a cold start with no
  // committed snapshot JSON.
  const seededSpots = useMemo<RankedSpot[]>(() => {
    const seeded = trendingEntriesToRankedSpots(initialTrending);
    if (seeded.length > 0) return seeded;
    const idx = initialMonth - 1;
    return rankSpotsByClimatology(filterFlyToDestinations(spots), initialMonth, sportMode)
      .slice(0, TRENDING_COUNT)
      .map((spot) => ({
        spot,
        windScore: spot.kiteableHoursByMonth?.[idx] ?? 0,
        proximityScore: 0,
        compositeScore: spot.kiteableHoursByMonth?.[idx] ?? 0,
        avgWindSpeedKts: spot.meanWindKtsByMonth?.[idx] ?? 0,
        peakWindSpeedKts: (spot.meanWindKtsByMonth?.[idx] ?? 0) * 1.35,
        dominantDirection: 225,
        forecast: [],
      }));
  }, [initialTrending, initialMonth, spots, sportMode]);

  // Trending pool membership still comes from the snapshot (best typical wind
  // this month). Card stars/kts overlay the live 14-day summary once it lands
  // — same source as the spot page — so the carousel cannot invent dummy
  // 4.4★ / 18 kts that contradict a calm forecast on the destination itself.
  const trendingSpots = seededSpots;

  return (
    <PriceRegistryProvider>
      {/* Fixed atmospheric backdrop — covers the viewport so it stays as the
          background across the whole homepage as the user scrolls. */}
      <div className="fixed inset-0 z-0 pointer-events-none bg-[radial-gradient(circle_at_80%_10%,rgba(0,64,221,0.2),transparent_42%),linear-gradient(145deg,#02040a,#071226_55%,#02040a)]" />

      <TopNav />

      <main className="pt-24 pb-32 relative z-10">
        <HeroSection spots={spots} origin={origin} onOriginChange={setOrigin} />

        <TrendingSpots spots={trendingSpots} loading={false} />
        <LazyClimatologyExplorer spots={spots} />

        {activeBanner && <AdBannerStrip banner={activeBanner} />}
      </main>

      <Footer />
      <BottomNav />
    </PriceRegistryProvider>
  );
}
