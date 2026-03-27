"use client";

import { useState } from "react";
import { SixMonthOpportunity } from "@/types";
import { OpportunityCard } from "./OpportunityCard";

interface SixMonthResultsProps {
  opportunities: SixMonthOpportunity[];
}

const REGIONS = ["All", "Europe", "Africa", "Americas", "Asia-Pacific"] as const;
type Region = typeof REGIONS[number];

const REGION_COUNTRIES: Record<Exclude<Region, "All">, string[]> = {
  Europe: ["Spain", "Greece", "Morocco", "France", "Portugal"],
  Africa: ["Morocco", "South Africa", "Mauritius", "Tanzania", "Egypt"],
  Americas: ["Dominican Republic", "Brazil", "Peru", "Venezuela", "Mexico", "USA", "Canada"],
  "Asia-Pacific": ["Vietnam", "Philippines", "Australia"],
};

export function SixMonthResults({ opportunities }: SixMonthResultsProps) {
  const [region, setRegion] = useState<Region>("All");
  const [seasonFilter, setSeasonFilter] = useState<"All" | "Prime" | "Shoulder">("All");

  const filtered = opportunities.filter((o) => {
    if (region !== "All") {
      const countries = REGION_COUNTRIES[region];
      if (!countries.includes(o.spot.country)) return false;
    }
    if (seasonFilter !== "All" && o.seasonLabel !== seasonFilter) return false;
    return true;
  });

  const shown = filtered.slice(0, 24);

  return (
    <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10">
      {/* Header */}
      <div className="mb-6">
        <h2 className="text-2xl font-bold text-on-surface">Best opportunities in the next 6 months</h2>
        <p className="text-on-surface-variant mt-1 text-sm">
          {opportunities.length} prime and shoulder-season windows — ranked by wind quality and proximity.
        </p>
      </div>

      {/* Filters */}
      <div className="flex flex-wrap gap-2 mb-6">
        {/* Region filter */}
        <div className="flex items-center gap-1 flex-wrap">
          {REGIONS.map((r) => (
            <button
              key={r}
              onClick={() => setRegion(r)}
              className={`px-3 py-1.5 rounded-full text-xs font-medium transition-colors ${
                region === r
                  ? "bg-kite-500 text-white"
                  : "bg-surface-container text-on-surface-variant hover:bg-surface-container-high"
              }`}
            >
              {r}
            </button>
          ))}
        </div>

        {/* Divider */}
        <div className="w-px bg-surface-container-high self-stretch mx-1" />

        {/* Season filter */}
        {(["All", "Prime", "Shoulder"] as const).map((s) => (
          <button
            key={s}
            onClick={() => setSeasonFilter(s)}
            className={`px-3 py-1.5 rounded-full text-xs font-medium transition-colors ${
              seasonFilter === s
                ? s === "Prime"
                  ? "bg-emerald-500 text-white"
                  : s === "Shoulder"
                  ? "bg-amber-500 text-white"
                  : "bg-slate-700 text-white"
                : "bg-surface-container text-on-surface-variant hover:bg-surface-container-high"
            }`}
          >
            {s === "All" ? "All seasons" : s}
          </button>
        ))}
      </div>

      {/* Results grid */}
      {shown.length === 0 ? (
        <div className="text-center py-16 text-on-surface-variant">
          <p className="text-lg font-medium">No matches for this filter</p>
          <p className="text-sm mt-1">Try a different region or season.</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4">
          {shown.map((opp) => (
            <OpportunityCard
              key={`${opp.spot.id}-${opp.year}-${opp.month}`}
              opportunity={opp}
            />
          ))}
        </div>
      )}

      {filtered.length > 24 && (
        <p className="text-center text-sm text-on-surface-variant mt-6">
          Showing top 24 of {filtered.length} opportunities
        </p>
      )}
    </section>
  );
}
