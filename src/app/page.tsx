import { Suspense } from "react";
import type { Metadata } from "next";
import { getAllSpots } from "@/lib/spots-db";
import { TrendingSeedRow } from "@/components/home/trending-seed-row";
import { loadHomepageTrendingCards } from "@/lib/homepage-trending";
import type { TrendingLiveCard } from "@/lib/trending-rank";
import { TopNav } from "@/components/layout/top-nav";
import { Footer } from "@/components/layout/footer";
import { BottomNav } from "@/components/layout/bottom-nav";
import { AdBannerStrip } from "@/components/ui/ad-banner";
import { activeBanner } from "@/lib/ads-config";
import { HomeClient, CLIMATOLOGY_SECTION_MIN_CLASS } from "./HomeClient";

// Spot data is static. Trending cards are today's live ≥15 kt worldwide
// spots (wind L1/L2), refreshed on the same 30-min cadence as spot pages.

export const revalidate = 1800;

export const metadata: Metadata = {
  alternates: { canonical: "/" },
};

function HomeSkeleton({ cards }: { cards: TrendingLiveCard[] }) {
  return (
    <>
      <TopNav />
      <main className="pt-24 pb-32 relative z-10">
        <section className="px-4 sm:px-6 md:px-12 mb-12 sm:mb-20">
          <div className="w-full max-w-[1400px] mx-auto">
            <div className="max-w-4xl mb-6 sm:mb-10">
              <p
                aria-hidden
                className="text-4xl sm:text-5xl md:text-7xl font-headline font-bold tracking-tighter leading-[0.95] sm:leading-[0.9] text-on-surface"
              >
                The best{" "}
                <span className="text-tertiary">wind</span> for your{" "}
                <span className="text-primary italic">money</span>
              </p>
            </div>
            {/* Same stacked vs bar height as SearchWindow so Trending does not
                jump when HomeClient hydrates. */}
            <div
              className="w-full rounded-2xl border-2 border-white/60 bg-[#0c162a] min-h-[360px] lg:min-h-[88px]"
              aria-hidden
            />
          </div>
        </section>
        <TrendingSeedRow cards={cards} />
        <div className={`${CLIMATOLOGY_SECTION_MIN_CLASS} mb-24`} aria-hidden />
        {activeBanner && <AdBannerStrip banner={activeBanner} />}
      </main>
      <Footer />
      <BottomNav />
    </>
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
