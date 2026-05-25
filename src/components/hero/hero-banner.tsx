"use client";

import { RankedSpot } from "@/types";
import { HeroSpotCard } from "./hero-spot-card";
import { LoadRipple } from "@/components/ui/load-ripple";
import { SilkBackground } from "@/components/ui/silk-background";

interface HeroBannerProps {
  spots: RankedSpot[];
  loading: boolean;
}

export function HeroBanner({ spots, loading }: HeroBannerProps) {
  return (
    <section className="relative overflow-hidden bg-[#02040a]">
      <SilkBackground />

      <div className="relative z-10 max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-16 md:py-24">
        <div className="text-center mb-10 md:mb-14">
          <h1 className="text-3xl md:text-5xl lg:text-6xl font-bold text-white mb-4">
            Where&apos;s the wind?
          </h1>
          <p className="text-lg md:text-xl text-white/60 max-w-2xl mx-auto">
            Live conditions at 25+ wind sport spots worldwide. Find your next session.
          </p>
        </div>

        <div className="mb-3">
          <h2 className="text-sm font-semibold text-white/50 uppercase tracking-wider text-center md:text-left">
            Top spots right now
          </h2>
        </div>

        {loading ? (
          <div className="min-h-[280px] flex items-center justify-center">
            <LoadRipple size={180} message="Reading wind worldwide…" />
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 md:gap-6">
            {spots.slice(0, 3).map((spot, i) => (
              <HeroSpotCard key={spot.spot.id} spot={spot} rank={i + 1} />
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
