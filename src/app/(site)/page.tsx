import { Suspense, type ReactNode } from "react";
import type { Metadata } from "next";
import { getAllSpots } from "@/lib/spots-db";
import { TrendingSpots, TrendingSpotsSkeleton } from "@/components/home/trending-spots";
import { loadHomepageTrendingCards } from "@/lib/homepage-trending";
import { HomeClient } from "./HomeClient";

// Spot data is static. Trending cards are today's live ≥10 kt worldwide
// spots (wind L1/L2), streamed in a Suspense child so soft-nav to `/`
// never waits on Open-Meteo cold fill.

export const revalidate = 1800;

export const metadata: Metadata = {
  alternates: { canonical: "/" },
};

async function HomepageTrending() {
  const cards = await loadHomepageTrendingCards();
  return <TrendingSpots cards={cards} />;
}

function TrendingFallback() {
  return <TrendingSpotsSkeleton />;
}

export default async function HomePage() {
  // Spots only — do NOT await trending here. Soft-nav TTFB stays Profile-fast;
  // the Suspense child streams cards when the memo / Open-Meteo fill finishes.
  const spots = await getAllSpots();
  const trending: ReactNode = (
    <Suspense key="homepage-trending" fallback={<TrendingFallback />}>
      <HomepageTrending />
    </Suspense>
  );
  return <HomeClient spots={spots} trending={trending} />;
}
