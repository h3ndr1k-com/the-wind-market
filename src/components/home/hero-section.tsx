"use client";

import { KiteSpot } from "@/types";
import { SearchWindow } from "@/components/search/search-window";

interface HeroSectionProps {
  spots?: KiteSpot[];
  origin: string;
  onOriginChange: (iata: string) => void;
}

export function HeroSection({ spots = [], origin, onOriginChange }: HeroSectionProps) {
  return (
    <section className="px-6 md:px-12 mb-20 relative overflow-hidden">
      <div className="w-full max-w-[1400px] mx-auto relative z-10">
        <div className="max-w-4xl mb-10">
          <h1 className="text-5xl md:text-7xl font-headline font-bold tracking-tighter mb-6 leading-[0.9] text-on-surface">
            The best{" "}
            <span className="text-primary italic">deal</span> for your{" "}
            <span className="text-tertiary">wind</span>
          </h1>

          <p className="text-lg text-on-surface/90 max-w-xl leading-relaxed">
            Find the best wind for your money. We track wind consistency, local
            costs, and water conditions across 450+ global spots to maximize your
            session time and savings.
          </p>
        </div>

        <SearchWindow spots={spots} origin={origin} onOriginChange={onOriginChange} />
      </div>

      {/* Background glow effects */}
      <div className="absolute -top-24 -right-24 w-96 h-96 bg-primary/10 blur-[120px] rounded-full pointer-events-none" />
      <div className="absolute top-1/2 right-12 w-64 h-64 bg-tertiary/5 blur-[80px] rounded-full pointer-events-none" />

      {/* Waving flag ripple effect overlay */}
      <div 
        className="absolute inset-0 pointer-events-none opacity-30 mix-blend-screen animate-ripple"
        style={{
          backgroundImage: `
            repeating-linear-gradient(45deg, transparent, rgba(41,151,255,0.06) 15%, transparent 30%),
            repeating-linear-gradient(-45deg, transparent, rgba(94,92,230,0.04) 20%, transparent 40%)
          `,
          backgroundSize: '200% 200%'
        }}
      />
    </section>
  );
}
