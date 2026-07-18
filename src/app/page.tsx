import { Suspense } from "react";
import type { Metadata } from "next";
import { getAllSpots } from "@/lib/spots-db";
import { getTrendingForMonth, type TrendingEntry } from "@/lib/trending-snapshot";
import { TrendingSeedRow } from "@/components/home/trending-seed-row";
import { HomeClient } from "./HomeClient";

// Spot data is static (in-memory KITE_SPOTS), so the home shell can be
// prerendered and served from the CDN instead of rendered per request — cuts
// the cold-start TTFB seen on desktop (1.69s). Wind/flight data still loads
// client-side after hydration, so freshness is unaffected.
export const revalidate = 3600;

export const metadata: Metadata = {
  alternates: { canonical: "/" },
};

// Skeleton paints layout chrome while HomeClient hydrates + the wind data
// resolves. HomeClient suspends on its client-only hooks (useSearchParams via
// useOriginAirport) during static prerender, so THIS fallback is what's in the
// initial HTML — which is why the Trending row is seeded HERE from the weekly
// precomputed snapshot (via TrendingSeedRow, a hook-free presentational variant
// that won't trip the useSearchParams prerender bailout). The row is real cards
// (not a progress bar) on first paint; once HomeClient hydrates (seeded with the
// same snapshot) it takes over and live wind refines the ratings in place.
function HomeSkeleton({ initialTrending }: { initialTrending: TrendingEntry[] }) {
  return (
    <main className="pt-24 pb-32">
      {/* Static tagline — rendered in the server HTML so it's present and
          identical on every viewport before hydration. No skeleton pulse, so
          the headline never "pops in" when HomeClient takes over. */}
      <section className="px-4 sm:px-6 md:px-12 mb-12 sm:mb-20">
        <div className="w-full max-w-[1400px] mx-auto">
          <div className="max-w-4xl">
            <h1 className="text-4xl sm:text-5xl md:text-7xl font-headline font-bold tracking-tighter leading-[0.95] sm:leading-[0.9] text-on-surface">
              The best{" "}
              <span className="text-tertiary">wind</span> for your{" "}
              <span className="text-primary italic">money</span>
            </h1>
          </div>
        </div>
      </section>
      {/* Instant Trending row from the precomputed snapshot. Renders real cards
          (no progress bar). No origin yet → no flight pricing (chips appear once
          HomeClient resolves origin + dates). Falls back to a pulse skeleton
          only when the snapshot has no entries for this month. */}
      {initialTrending.length > 0 ? (
        <TrendingSeedRow entries={initialTrending} />
      ) : (
        <div className="px-6 md:px-12 mb-24">
          <div className="h-3 w-32 bg-surface-container/40 rounded animate-pulse mb-2" />
          <div className="h-8 w-48 bg-surface-container/50 rounded animate-pulse mb-6" />
          <div className="flex gap-6 overflow-hidden">
            {[1, 2, 3].map((i) => (
              <div
                key={i}
                className="min-w-[280px] md:min-w-[320px] h-72 bg-surface-container/40 rounded-2xl animate-pulse"
              />
            ))}
          </div>
        </div>
      )}
    </main>
  );
}

export default async function HomePage() {
  const spots = await getAllSpots();
  // Current UTC calendar month drives the snapshot slice — UTC so it matches
  // trendingMonth() (trending-window.ts), which the warm cron uses to pick the
  // set it pre-prices. Computed once on the server and passed to HomeClient so
  // its Phase-1 seed uses the SAME month — no Date-derived divergence between
  // the SSR fallback and the hydrated client.
  const currentMonth = new Date().getUTCMonth() + 1;
  const initialTrending = getTrendingForMonth(currentMonth);
  return (
    <Suspense fallback={<HomeSkeleton initialTrending={initialTrending} />}>
      <HomeClient
        spots={spots}
        initialTrending={initialTrending}
        initialMonth={currentMonth}
      />
    </Suspense>
  );
}
