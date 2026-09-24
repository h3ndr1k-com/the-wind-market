"use client";

import { useEffect, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { KiteSpot } from "@/types";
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
import type { TrendingLiveCard } from "@/lib/trending-rank";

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
  trendingCards: TrendingLiveCard[];
}

export function HomeClient({ spots, trendingCards }: HomeClientProps) {
  const { location, requestLocation } = useGeolocation();
  const { origin, setOrigin } = useOriginAirport();

  // Prefill departure for Find Deals via geolocation; Trending is wind-only.
  useEffect(() => {
    if (!origin && !location) requestLocation();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <PriceRegistryProvider>
      {/* Fixed atmospheric backdrop — covers the viewport so it stays as the
          background across the whole homepage as the user scrolls. */}
      <div className="fixed inset-0 z-0 pointer-events-none bg-[radial-gradient(circle_at_80%_10%,rgba(0,64,221,0.2),transparent_42%),linear-gradient(145deg,#02040a,#071226_55%,#02040a)]" />

      <TopNav />

      <main className="pt-24 pb-32 relative z-10">
        <HeroSection spots={spots} origin={origin} onOriginChange={setOrigin} />

        <TrendingSpots cards={trendingCards} />
        <LazyClimatologyExplorer spots={spots} />

        {activeBanner && <AdBannerStrip banner={activeBanner} />}
      </main>

      <Footer />
      <BottomNav />
    </PriceRegistryProvider>
  );
}
