import { Suspense } from "react";
import type { Metadata } from "next";
import { getAllSpots } from "@/lib/spots-db";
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

// Skeleton paints layout chrome while HomeClient hydrates. TrendingSeedRow is
// a hook-free loading shell (no climatology stars) so first paint never lies
// about live worldwide wind; HomeClient's /api/trending fetch fills the row.
function HomeSkeleton() {
  return (
    <main className="pt-24 pb-32">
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
      <TrendingSeedRow />
    </main>
  );
}

export default async function HomePage() {
  const spots = await getAllSpots();
  return (
    <Suspense fallback={<HomeSkeleton />}>
      <HomeClient spots={spots} />
    </Suspense>
  );
}
