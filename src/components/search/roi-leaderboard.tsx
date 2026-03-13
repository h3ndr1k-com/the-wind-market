"use client";

import Link from "next/link";
import { RankedSpot } from "@/types";
import { degreesToCardinal, windQualityBg } from "@/lib/utils";

interface RoiLeaderboardProps {
  results: RankedSpot[];
}

export function RoiLeaderboard({ results }: RoiLeaderboardProps) {
  const top = results.slice(0, 10);

  return (
    <section className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 py-12 md:py-16">
      <div className="bg-white rounded-2xl shadow-xl overflow-hidden border border-slate-200">

        {/* Banner */}
        <div className="bg-gradient-to-br from-kite-950 via-kite-800 to-kite-600 p-8 text-center text-white">
          <h2 className="text-3xl font-extrabold tracking-tight mb-1">Best Wind Right Now</h2>
          <p className="text-white/60 text-base">Top 10 spots ranked by wind quality over the next 48 hours</p>
        </div>

        {/* Table */}
        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="bg-kite-900 text-white">
              <tr>
                <th className="px-5 py-4 font-semibold w-12 text-center">#</th>
                <th className="px-5 py-4 font-semibold">Destination</th>
                <th className="px-5 py-4 font-semibold text-center">Avg Wind</th>
                <th className="px-5 py-4 font-semibold text-center">Direction</th>
                <th className="px-5 py-4 font-semibold text-center">Kiteable hrs</th>
                <th className="px-5 py-4 font-semibold text-center">Wind Score</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-slate-700">
              {top.map((ranked, i) => {
                const kiteableHours = ranked.forecast.filter((h) => h.windSpeedKts >= 12).length;
                const badgeClass = windQualityBg(ranked.avgWindSpeedKts);
                return (
                  <tr
                    key={ranked.spot.id}
                    className={i % 2 === 0 ? "bg-white" : "bg-slate-50"}
                  >
                    <td className="px-5 py-4 font-bold text-slate-900 text-center text-lg">
                      {i + 1}.
                    </td>
                    <td className="px-5 py-4">
                      <Link
                        href={`/spots/${ranked.spot.id}`}
                        className="font-semibold text-slate-800 hover:text-kite-600 transition-colors"
                      >
                        {ranked.spot.name}
                      </Link>
                      <p className="text-xs text-slate-400">{ranked.spot.country}</p>
                    </td>
                    <td className="px-5 py-4 text-center">
                      <span className="font-bold text-slate-900">
                        {Math.round(ranked.avgWindSpeedKts)} kts
                      </span>
                    </td>
                    <td className="px-5 py-4 text-center text-slate-600">
                      {degreesToCardinal(ranked.dominantDirection)}
                    </td>
                    <td className="px-5 py-4 text-center">
                      <span className="font-semibold text-slate-900">{kiteableHours}h</span>
                    </td>
                    <td className="px-5 py-4 text-center">
                      <span className={`inline-block text-xs font-semibold rounded-full px-2.5 py-1 ${badgeClass}`}>
                        {ranked.windScore}/100
                      </span>
                    </td>
                  </tr>
                );
              })}
              {top.length === 0 && (
                <tr>
                  <td colSpan={6} className="px-5 py-12 text-center text-slate-400">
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
