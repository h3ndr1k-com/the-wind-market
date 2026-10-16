"use client";

import { KiteSpot } from "@/types";
import { useGeolocation } from "@/hooks/useGeolocation";
import { useOriginAirport } from "@/hooks/useOriginAirport";
import { HeroSection } from "@/components/home/hero-section";

// Isolated so useOriginAirport (useSearchParams) only suspends this island.
// The document H1 is a sibling outside Suspense (see HomeClient) so SSR and
// hydrated DOM both expose getByRole('heading', /best wind…/) without waiting
// on Open-Meteo or duplicating the heading.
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
    />
  );
}
