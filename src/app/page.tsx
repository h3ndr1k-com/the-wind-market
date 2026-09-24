import { Suspense } from "react";
import type { Metadata } from "next";
import { getAllSpots } from "@/lib/spots-db";
import { TrendingSeedRow } from "@/components/home/trending-seed-row";
import { loadHomepageTrendingCards } from "@/lib/homepage-trending";
import type { TrendingLiveCard } from "@/lib/trending-rank";
import { HomeClient } from "./HomeClient";

// Spot data is static (in-memory KITE_SPOTS). Trending kts come from the
// wind L1/L2 cache (today's forecast), refreshed on the same 30-min cadence
// as spot pages.
export const revalidate = 1800;

export const metadata: Metadata = {
  alternates: { canonical: "/" },
};

function HomeSkeleton({ cards }: { cards: TrendingLiveCard[] }) {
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
      <TrendingSeedRow cards={cards} />
    </main>
  );
}

export default async function HomePage() {
  const [spots, trendingCards] = await Promise.all([
    getAllSpots(),
    loadHomepageTrendingCards(),
  ]);
  return (
    <Suspense fallback={<HomeSkeleton cards={trendingCards} />}>
      <HomeClient spots={spots} trendingCards={trendingCards} />
    </Suspense>
  );
}
