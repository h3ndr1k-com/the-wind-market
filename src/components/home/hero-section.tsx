"use client";

import { KiteSpot } from "@/types";
import { SearchWindow } from "@/components/search/search-window";

export const HERO_HEADLINE_CLASS =
  "text-4xl sm:text-5xl md:text-7xl font-headline font-bold tracking-tighter leading-[0.95] sm:leading-[0.9] text-on-surface";

/** Document H1 — lives outside the useSearchParams Suspense island. */
export function HeroHeadline() {
  return (
    <h1 className={HERO_HEADLINE_CLASS}>
      The best <span className="text-tertiary">wind</span> for your{" "}
      <span className="text-primary italic">money</span>
    </h1>
  );
}

interface HeroSectionProps {
  spots?: KiteSpot[];
  origin: string;
  onOriginChange: (iata: string) => void;
  onOriginFieldFocus?: () => void;
}

/** Search shell only — origin/geo hooks may suspend; headline is a sibling. */
export function HeroSection({
  spots = [],
  origin,
  onOriginChange,
  onOriginFieldFocus,
}: HeroSectionProps) {
  return (
    <SearchWindow
      spots={spots}
      origin={origin}
      onOriginChange={onOriginChange}
      onOriginFieldFocus={onOriginFieldFocus}
    />
  );
}
