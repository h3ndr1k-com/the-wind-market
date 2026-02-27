"use client";

import { RankedSpot } from "@/types";
import { HeroSpotCard } from "./hero-spot-card";
import { HeroCardSkeleton } from "@/components/ui/loading-skeleton";

interface HeroBannerProps {
  spots: RankedSpot[];
  loading: boolean;
}

export function HeroBanner({ spots, loading }: HeroBannerProps) {
  return (
    <section className="relative bg-gradient-to-br from-kite-950 via-kite-800 to-kite-600 overflow-hidden">
      {/* Decorative background elements */}
      <div className="absolute inset-0 opacity-10">
        <div className="absolute top-10 left-10 w-72 h-72 rounded-full bg-white blur-3xl" />
        <div className="absolute bottom-10 right-10 w-96 h-96 rounded-full bg-kite-400 blur-3xl" />
      </div>

      <div className="relative max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-16 md:py-24">
        <div className="text-center mb-10 md:mb-14">
          <h1 className="text-3xl md:text-5xl lg:text-6xl font-bold text-white mb-4">
            Best wind for your buck
          </h1>
          <p className="text-lg md:text-xl text-white/60 max-w-2xl mx-auto">
            Find the perfect kite trip. Wind forecasts, flights, and stays — all in one place.
          </p>
        </div>

        <div className="mb-3">
          <h2 className="text-sm font-semibold text-white/50 uppercase tracking-wider text-center md:text-left">
            Top spots right now
          </h2>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 md:gap-6">
          {loading ? (
            <>
              <HeroCardSkeleton />
              <HeroCardSkeleton />
              <HeroCardSkeleton />
            </>
          ) : (
            spots.slice(0, 3).map((spot, i) => (
              <HeroSpotCard key={spot.spot.id} spot={spot} rank={i + 1} />
            ))
          )}
        </div>
      </div>
    </section>
  );
}
