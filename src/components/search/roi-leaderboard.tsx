"use client";

import Link from "next/link";
import { RankedSpot } from "@/types";
import { degreesToCardinal } from "@/lib/utils";
import { windChipStyle } from "@/lib/wind-color";
import { useSportMode } from "@/components/providers/sport-mode-provider";
import { SPORT_CONFIG } from "@/lib/sport-config";

interface RoiLeaderboardProps {
  results: RankedSpot[];
}

export function RoiLeaderboard({ results }: RoiLeaderboardProps) {
  const { sportMode } = useSportMode();
  // Drop dead-air spots (no wind, no kiteable days) before showing the
  // top 10 — they're noise in a "best wind right now" board.
  const top = results
    .filter(
      (r) =>
        r.forecast.length === 0 ||
        (r.avgWindSpeedKts > 0 && (r.kiteableDaysPct ?? 0) > 0),
    )
    .slice(0, 10);

  return (
    <section className="max-w-4xl mx-auto px-3 sm:px-6 lg:px-8 py-8 sm:py-12 md:py-16">
      <div className="bg-surface-bright rounded-2xl shadow-xl overflow-hidden border border-outline">

        {/* Banner */}
        <div className="bg-gradient-to-br from-kite-950 via-kite-800 to-kite-600 p-5 sm:p-8 text-center text-white">
          <h2 className="text-xl sm:text-3xl font-extrabold tracking-tight mb-1">Best Wind Right Now</h2>
          <p className="text-white/60 text-xs sm:text-base">Top 10 spots ranked by wind quality over the next 48 hours</p>
        </div>

        {/* Table */}
        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="bg-kite-900 text-white">
              <tr>
                <th className="px-2 sm:px-5 py-3 sm:py-4 font-semibold w-10 sm:w-12 text-center">#</th>
                <th className="px-2 sm:px-5 py-3 sm:py-4 font-semibold">Destination</th>
                <th className="px-2 sm:px-5 py-3 sm:py-4 font-semibold text-center">Wind</th>
                <th className="hidden sm:table-cell px-5 py-4 font-semibold text-center">Direction</th>
                <th className="hidden sm:table-cell px-5 py-4 font-semibold text-center">{sportMode === 'wing' ? 'Wingable hrs' : sportMode === 'windsurf' ? 'Sailable hrs' : 'Kiteable hrs'}</th>
                <th className="px-2 sm:px-5 py-3 sm:py-4 font-semibold text-center">Score</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-outline-variant text-on-surface">
              {top.map((ranked, i) => {
                const minKts = SPORT_CONFIG[sportMode].minKts;
                const kiteableHours = ranked.forecast.filter((h) => h.windSpeedKts >= minKts).length;
                const badgeStyle = windChipStyle(ranked.avgWindSpeedKts);
                return (
                  <tr
                    key={ranked.spot.id}
                    className={i % 2 === 0 ? "bg-surface-bright" : "bg-surface-container-low"}
                  >
                    <td className="px-2 sm:px-5 py-3 sm:py-4 font-bold text-on-surface text-center text-base sm:text-lg">
                      {i + 1}.
                    </td>
                    <td className="px-2 sm:px-5 py-3 sm:py-4">
                      <Link
                        href={`/spots/${ranked.spot.id}`}
                        className="font-semibold text-on-surface hover:text-kite-600 transition-colors block"
                      >
                        {ranked.spot.name}
                      </Link>
                      <p className="text-xs text-on-surface-variant">
                        {ranked.spot.country}
                        <span className="sm:hidden"> · {degreesToCardinal(ranked.dominantDirection)} · {kiteableHours}h</span>
                      </p>
                    </td>
                    <td className="px-2 sm:px-5 py-3 sm:py-4 text-center">
                      <span className="font-bold text-on-surface whitespace-nowrap">
                        {Math.round(ranked.avgWindSpeedKts)}<span className="hidden sm:inline"> kts</span>
                      </span>
                    </td>
                    <td className="hidden sm:table-cell px-5 py-4 text-center text-on-surface-variant">
                      {degreesToCardinal(ranked.dominantDirection)}
                    </td>
                    <td className="hidden sm:table-cell px-5 py-4 text-center">
                      <span className="font-semibold text-on-surface">{kiteableHours}h</span>
                    </td>
                    <td className="px-2 sm:px-5 py-3 sm:py-4 text-center">
                      <span
                        className="inline-block text-[10px] sm:text-xs font-semibold rounded-full px-2 sm:px-2.5 py-1 whitespace-nowrap"
                        style={badgeStyle}
                      >
                        {ranked.windScore}<span className="hidden sm:inline">/100</span>
                      </span>
                    </td>
                  </tr>
                );
              })}
              {top.length === 0 && (
                <tr>
                  <td colSpan={6} className="px-5 py-12 text-center text-on-surface-variant">
                    Loading wind data...
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  );
}
