"use client";

import { KiteSpot } from "@/types";
import { SearchWindow } from "@/components/search/search-window";

interface HeroSectionProps {
  spots?: KiteSpot[];
  origin: string;
  onOriginChange: (iata: string) => void;
  onOriginFieldFocus?: () => void;
  /** Suspense fallback only — keeps layout without a second document H1. */
  suppressPageHeading?: boolean;
}

export function HeroSection({
  spots = [],
  origin,
  onOriginChange,
  onOriginFieldFocus,
  suppressPageHeading = false,
}: HeroSectionProps) {
  const headline = (
    <>
      The best <span className="text-tertiary">wind</span> for your{" "}
      <span className="text-primary italic">money</span>
    </>
  );
  const headlineClass =
    "text-4xl sm:text-5xl md:text-7xl font-headline font-bold tracking-tighter leading-[0.95] sm:leading-[0.9] text-on-surface";

  return (
    <section className="px-4 sm:px-6 md:px-12 mb-12 sm:mb-20 relative">
      <div className="w-full max-w-[1400px] mx-auto relative z-10">
        <div className="max-w-4xl mb-6 sm:mb-10">
          {suppressPageHeading ? (
            <p aria-hidden className={headlineClass}>
              {headline}
            </p>
          ) : (
            <h1 className={headlineClass}>{headline}</h1>
          )}
        </div>

        <SearchWindow
          spots={spots}
          origin={origin}
          onOriginChange={onOriginChange}
          onOriginFieldFocus={onOriginFieldFocus}
        />
      </div>

      {/* Background glow effects */}
      <div className="absolute -top-24 -right-24 w-96 h-96 bg-primary/10 blur-[120px] rounded-full pointer-events-none" />
      <div className="absolute top-1/2 right-12 w-64 h-64 bg-tertiary/5 blur-[80px] rounded-full pointer-events-none" />
    </section>
  );
}
