"use client";

import Link from "next/link";
import { SixMonthOpportunity } from "@/types";
import { useSportMode } from "@/components/providers/sport-mode-provider";

interface OpportunityCardProps {
  opportunity: SixMonthOpportunity;
}

const SEASON_STYLES = {
  Prime: {
    headerBg: "bg-gradient-to-r from-emerald-500 to-teal-500",
    badge: "bg-emerald-100 text-emerald-700",
    dot: "bg-emerald-500",
  },
  Shoulder: {
    headerBg: "bg-gradient-to-r from-amber-400 to-orange-400",
    badge: "bg-amber-100 text-amber-700",
    dot: "bg-amber-500",
  },
  "Off Season": {
    headerBg: "bg-gradient-to-r from-slate-400 to-slate-500",
    badge: "bg-surface-container text-on-surface-variant",
    dot: "bg-slate-400",
  },
};

export function OpportunityCard({ opportunity }: OpportunityCardProps) {
  const { spot, monthName, year, seasonLabel, estimatedKiteableDays, compositeScore } = opportunity;
  const styles = SEASON_STYLES[seasonLabel];
  const { sportMode } = useSportMode();

  return (
    <Link
      href={`/spots/${spot.id}`}
      className="group block rounded-2xl border border-outline bg-surface-bright overflow-hidden hover:shadow-lg hover:border-outline-variant transition-all duration-200"
    >
      {/* Month header strip */}
      <div className={`${styles.headerBg} px-4 py-3 flex items-center justify-between`}>
        <span className="text-white font-bold text-sm tracking-wide">
          {monthName} {year}
        </span>
        <span className={`text-xs font-semibold px-2 py-0.5 rounded-full bg-surface-bright/20 text-white`}>
          {seasonLabel}
        </span>
      </div>

      {/* Card body */}
      <div className="p-4">
        {/* Spot name + country */}
        <div className="mb-3">
          <h3 className="font-bold text-on-surface text-base group-hover:text-kite-600 transition-colors leading-tight">
            {spot.name}
          </h3>
          <p className="text-xs text-on-surface-variant mt-0.5">{spot.country}</p>
        </div>

        {/* Stats */}
        <div className="flex items-center gap-3 text-xs text-on-surface-variant">
          {/* Kiteable days */}
          <div className="flex items-center gap-1">
            <svg className="w-3.5 h-3.5 text-kite-500" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M12 3v1m0 16v1m9-9h-1M4 12H3m15.364-6.364l-.707.707M6.343 17.657l-.707.707M17.657 17.657l-.707-.707M6.343 6.343l-.707-.707" />
            </svg>
            <span>~{estimatedKiteableDays} {sportMode === 'wing' ? 'wingable' : 'kiteable'} days</span>
          </div>

          {/* Separator */}
          <span className="text-slate-300">·</span>

          {/* Airport */}
          <div className="flex items-center gap-1">
            <svg className="w-3.5 h-3.5 text-on-surface-variant" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M12 19l9 2-9-18-9 18 9-2zm0 0v-8" />
            </svg>
            <span className="font-mono">{spot.nearestAirport}</span>
          </div>
        </div>

        {/* Conditions */}
        <div className="flex flex-wrap gap-1 mt-3">
          {spot.conditions.slice(0, 2).map((c) => (
            <span key={c} className="text-xs px-2 py-0.5 rounded-full bg-surface-container text-on-surface-variant capitalize">
              {c}
            </span>
          ))}
          {spot.skillLevels.slice(0, 1).map((s) => (
            <span key={s} className="text-xs px-2 py-0.5 rounded-full bg-kite-50 text-kite-700 capitalize">
              {s}
            </span>
          ))}
        </div>

        {/* Score */}
        <div className="mt-3 pt-3 border-t border-outline-variant flex items-center justify-between">
          <span className="text-xs text-on-surface-variant">Match score</span>
          <div className="flex items-center gap-1.5">
            <div className={`w-2 h-2 rounded-full ${styles.dot}`} />
            <span className="text-sm font-bold text-on-surface">{compositeScore}</span>
          </div>
        </div>
      </div>
    </Link>
  );
}
