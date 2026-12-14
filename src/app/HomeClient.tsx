"use client";

import { Suspense, useEffect, useRef, useState, type ReactNode } from "react";
import dynamic from "next/dynamic";
import { KiteSpot } from "@/types";
import { TopNav } from "@/components/layout/top-nav";
import { BottomNav } from "@/components/layout/bottom-nav";
import { Footer } from "@/components/layout/footer";
import { HomeHero, HomeHeroFallback } from "@/components/home/home-hero";
import { HeroHeadline } from "@/components/home/hero-section";
import { HomeTripProvider } from "@/contexts/home-trip";
import { PriceRegistryProvider } from "@/contexts/price-registry";
import { AdBannerStrip } from "@/components/ui/ad-banner";
import { activeBanner } from "@/lib/ads-config";

/** Countries-view footprint so the footer does not jump when the explorer mounts. */
export const CLIMATOLOGY_SECTION_MIN_CLASS = "min-h-[640px]";

// ClimatologyExplorer pulls in Leaflet (~80KB) via ClimatologyMap. It lives
// below the fold — defer until the home shell + Trending row are hydrated.
const ClimatologyExplorer = dynamic(
  () => import("@/components/home/climatology-explorer").then((m) => m.ClimatologyExplorer),
  {
    ssr: false,
    loading: () => (
      <div className={`${CLIMATOLOGY_SECTION_MIN_CLASS} mb-24`} aria-hidden />
    ),
  },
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
    <div
      ref={markerRef}
      className={`${CLIMATOLOGY_SECTION_MIN_CLASS}${visible ? "" : " mb-24"}`}
    >
      {visible ? <ClimatologyExplorer spots={spots} /> : null}
    </div>
  );
}

interface HomeClientProps {
  spots: KiteSpot[];
  /** Server Suspense tree — streams Trending without blocking the home shell. */
  trending: ReactNode;
}

export function HomeClient({ spots, trending }: HomeClientProps) {
  return (
    <PriceRegistryProvider>
      {/* Fixed atmospheric backdrop — covers the viewport so it stays as the
          background across the whole homepage as the user scrolls. */}
      <div className="fixed inset-0 z-0 pointer-events-none bg-[radial-gradient(circle_at_80%_10%,rgba(0,64,221,0.2),transparent_42%),linear-gradient(145deg,#02040a,#071226_55%,#02040a)]" />

      <TopNav />

      <main className="pt-24 pb-32 relative z-10">
        <HomeTripProvider>
          <section className="px-4 sm:px-6 md:px-12 mb-12 sm:mb-20 relative">
            <div className="w-full max-w-[1400px] mx-auto relative z-10">
              <div className="max-w-4xl mb-6 sm:mb-10">
                <HeroHeadline />
              </div>
              <Suspense fallback={<HomeHeroFallback spots={spots} />}>
                <HomeHero spots={spots} />
              </Suspense>
            </div>
            <div className="absolute -top-24 -right-24 w-96 h-96 bg-primary/10 blur-[120px] rounded-full pointer-events-none" />
            <div className="absolute top-1/2 right-12 w-64 h-64 bg-tertiary/5 blur-[80px] rounded-full pointer-events-none" />
          </section>

          {trending}
        </HomeTripProvider>
        <LazyClimatologyExplorer spots={spots} />

        {activeBanner && <AdBannerStrip banner={activeBanner} />}
      </main>

      <Footer />
      <BottomNav />
    </PriceRegistryProvider>
  );
}
