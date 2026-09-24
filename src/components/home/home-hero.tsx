"use client";

import { useEffect } from "react";
import { KiteSpot } from "@/types";
import { useGeolocation } from "@/hooks/useGeolocation";
import { useOriginAirport } from "@/hooks/useOriginAirport";
import { HeroSection } from "@/components/home/hero-section";

// Isolated so useOriginAirport (useSearchParams) only suspends this island.
// Trending is a sibling and keeps painting from the climatology snapshot.
export function HomeHero({ spots }: { spots: KiteSpot[] }) {
  const { location, requestLocation } = useGeolocation();
  const { origin, setOrigin } = useOriginAirport();

  useEffect(() => {
    if (!origin && !location) requestLocation();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <HeroSection spots={spots} origin={origin} onOriginChange={setOrigin} />
  );
}

export function HomeHeroFallback({ spots }: { spots: KiteSpot[] }) {
  return <HeroSection spots={spots} origin="" onOriginChange={() => {}} />;
}
