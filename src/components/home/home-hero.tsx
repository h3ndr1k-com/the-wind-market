"use client";

import { KiteSpot } from "@/types";
import { useGeolocation } from "@/hooks/useGeolocation";
import { useOriginAirport } from "@/hooks/useOriginAirport";
import { HeroSection } from "@/components/home/hero-section";

// Isolated so useOriginAirport (useSearchParams) only suspends this island.
// Trending is a sibling and keeps painting from the climatology snapshot.
export function HomeHero({ spots }: { spots: KiteSpot[] }) {
  const { location, requestLocation } = useGeolocation();
  const { origin, setOrigin } = useOriginAirport();

  return (
    <HeroSection
      spots={spots}
      origin={origin}
      onOriginChange={setOrigin}
      onOriginFieldFocus={() => {
        if (!origin && !location) requestLocation();
      }}
    />
  );
}

export function HomeHeroFallback({ spots }: { spots: KiteSpot[] }) {
  return (
    <HeroSection
      spots={spots}
      origin=""
      onOriginChange={() => {}}
      suppressPageHeading
    />
  );
}
