"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { KiteSpot, RankedSpot } from "@/types";
import { rankSpotsByClimatology } from "@/lib/scoring";
import {
  trendingEntriesToRankedSpots,
  type TrendingEntry,
} from "@/lib/trending-snapshot";
import { findNearestAirport } from "@/lib/utils";
import { TRENDING_COUNT, trendingTripWindow } from "@/lib/trending-window";
import { useSportMode } from "@/components/providers/sport-mode-provider";
import { useWindSummaries } from "@/hooks/useWindData";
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
  const [liveWindEnabled, setLiveWindEnabled] = useState(false);

  // The weekly snapshot already paints real Trending cards in the server HTML.
  // On mobile, wait until the load event and an idle window before downloading
  // and parsing ~1 MB of live hourly forecasts. Desktop keeps the eager path.
  useEffect(() => {
    if (window.matchMedia("(min-width: 768px)").matches) {
      setLiveWindEnabled(true);
      return;
    }
    type IdleWindow = Window & {
      requestIdleCallback?: (cb: () => void, options?: { timeout: number }) => number;
      cancelIdleCallback?: (handle: number) => void;
    };
    const w = window as IdleWindow;
    let idleHandle: number | undefined;
    let timeoutHandle: ReturnType<typeof setTimeout> | undefined;
    const schedule = () => {
      if (w.requestIdleCallback) {
        idleHandle = w.requestIdleCallback(() => setLiveWindEnabled(true), {
          timeout: 4000,
        });
      } else {
        timeoutHandle = setTimeout(() => setLiveWindEnabled(true), 1500);
      }
    };
    if (document.readyState === "complete") schedule();
    else window.addEventListener("load", schedule, { once: true });
    return () => {
      window.removeEventListener("load", schedule);
      if (idleHandle != null) w.cancelIdleCallback?.(idleHandle);
      if (timeoutHandle != null) clearTimeout(timeoutHandle);
    };
  }, []);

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

  // Pinned trip window for the Trending row's flight prices — the SAME window
  // the nightly warm cron pre-prices (trending-window.ts), so the row loads
  // instantly from cache instead of cascading into live Duffel calls. Stable
  // all week (recomputed once per render off the current date; the value only
  // advances on the week boundary). Ignores any ?depart= URL param — this row
  // is a fixed showcase, not a user-driven search.
  const tripWindow = useMemo(() => trendingTripWindow(new Date()), []);

  // The FIXED Trending pool: the full snapshot pool (≤15 clusters) for the
  // server's current month. Deterministic (no Date/random/geo) so it's
  // byte-identical to the SSR HTML — instant paint, no hydration mismatch.
  // Membership is frozen for the month; live wind only refines each card's
  // numbers in place. TrendingSpots prices the whole pool and displays the
  // top-10 that resolved a real price (the pool headroom is what keeps the
  // row full when some spots aren't reachable from the visitor's origin).
  // Falls back to current-month climatology only on a cold start with no
  // committed snapshot JSON.
  const seededSpots = useMemo<RankedSpot[]>(() => {
    const seeded = trendingEntriesToRankedSpots(initialTrending);
    if (seeded.length > 0) return seeded;
    const idx = initialMonth - 1;
    return rankSpotsByClimatology(spots, initialMonth, sportMode)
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

  // Live wind for ONLY the fixed pool (≤15, not the old 40) — fetched
  // client-side, Phase 2, so it never blocks LCP.
  const trendingIds = useMemo(() => seededSpots.map((r) => r.spot.id), [seededSpots]);
  const { summaries, error } = useWindSummaries(
    liveWindEnabled ? trendingIds : [],
    sportMode,
  );

  // Live wind refines the fixed pool IN PLACE, matched by spot id. Order and
  // membership are preserved — TrendingSpots re-scores + sorts the 10 for the
  // star badges, but never adds or drops a spot.
  const trendingSpots = useMemo<RankedSpot[]>(() => {
    if (!summaries) return seededSpots;
    return seededSpots.map((seed) => {
      const live = summaries.get(seed.spot.id);
      if (!live) return seed;
      return {
        spot: seed.spot,
        ...live,
        proximityScore: 0,
        compositeScore: live.windScore,
        forecast: [],
        minWindKts: 15,
      };
    });
  }, [seededSpots, summaries]);

  // Loader only on a TRUE cold start — no seed to render at all. With a seed
  // present the row paints immediately; TrendingSpots holds behind its own
  // price loader until flight prices settle, then reveals.
  const trendingLoading = !summaries && trendingSpots.length === 0;

  return (
    <PriceRegistryProvider>
      {/* Fixed silk backdrop — covers the viewport so it stays as the
          atmospheric background across the whole homepage as the user
          scrolls. Sized to viewport (not page content) to keep the canvas
          render cost bounded. */}
      <div className="fixed inset-0 z-0 pointer-events-none bg-[radial-gradient(circle_at_80%_10%,rgba(0,64,221,0.2),transparent_42%),linear-gradient(145deg,#02040a,#071226_55%,#02040a)]">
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
          depart={tripWindow.depart}
          returnDate={tripWindow.returnDate}
        />
        <LazyClimatologyExplorer spots={spots} />

        {activeBanner && <AdBannerStrip banner={activeBanner} />}
      </main>

      <Footer />
      <BottomNav />
    </PriceRegistryProvider>
  );
}
