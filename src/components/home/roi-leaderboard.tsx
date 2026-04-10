"use client";

import { useState } from "react";
import Link from "next/link";
import { RankedSpot, KiteSpot } from "@/types";
import { StarRating as TripStarRating } from "@/components/ui/star-rating";
import { useFlightPrice } from "@/hooks/useFlightPrice";
import { FlightPriceChip } from "@/components/ui/flight-price-chip";

interface RoiLeaderboardProps {
  spots: RankedSpot[];
  loading: boolean;
  // New optional price props
  origin?: string;
  depart?: string | null;
  returnDate?: string | null;
}

function PriceCell({
  spot,
  origin,
  depart,
  returnDate,
}: {
  spot: KiteSpot;
  origin: string;
  depart: string | null;
  returnDate: string | null;
}) {
  const { price, loading, unavailable } = useFlightPrice({
    origin,
    destination: spot.nearestAirport,
    depart,
    returnDate,
  });
  return (
    <FlightPriceChip
      status={loading ? "loading" : unavailable || !price ? "unavailable" : "price"}
      price={price}
      size="sm"
    />
  );
}

type SortMode = "value" | "difficulty" | "rating";

function getSkillLabel(spot: RankedSpot): string {
  const levels = spot.spot.skillLevels;
  if (levels.includes("advanced")) return "Expert";
  if (levels.includes("intermediate")) return "Intermediate";
  return "Beginner";
}

function getSkillColor(label: string): string {
  if (label === "Expert") return "text-tertiary";
  if (label === "Intermediate") return "text-primary-fixed-dim";
  return "text-primary";
}

function estimateTripCost(spot: RankedSpot): number {
  // Simple heuristic based on distance/region
  const country = spot.spot.country.toLowerCase();
  if (country.includes("brazil") || country.includes("morocco"))
    return 1200 + Math.round(Math.random() * 400);
  if (
    country.includes("egypt") ||
    country.includes("vietnam") ||
    country.includes("philippines") ||
    country.includes("sri lanka")
  )
    return 900 + Math.round(Math.random() * 300);
  if (
    country.includes("mauritius") ||
    country.includes("hawaii") ||
    country.includes("australia")
  )
    return 1800 + Math.round(Math.random() * 500);
  return 1400 + Math.round(Math.random() * 400);
}

function StarRating({ rating }: { rating: number }) {
  const full = Math.floor(rating);
  const hasHalf = rating - full >= 0.3;
  const stars = [];

  for (let i = 0; i < full; i++) {
    stars.push(
      <span
        key={`full-${i}`}
        className="material-symbols-outlined text-[12px] text-yellow-500"
        style={{ fontVariationSettings: "'FILL' 1" }}
      >
        star
      </span>
    );
  }
  if (hasHalf) {
    stars.push(
      <span
        key="half"
        className="material-symbols-outlined text-[12px] text-yellow-500"
        style={{ fontVariationSettings: "'FILL' 0.5" }}
      >
        star_half
      </span>
    );
  }
  while (stars.length < 5) {
    stars.push(
      <span
        key={`empty-${stars.length}`}
        className="material-symbols-outlined text-[12px] text-yellow-500"
        style={{ fontVariationSettings: "'FILL' 0" }}
      >
        star
      </span>
    );
  }

  return <div className="flex">{stars}</div>;
}

export function RoiLeaderboard({ spots, loading, origin, depart, returnDate }: RoiLeaderboardProps) {
  const [sortMode, setSortMode] = useState<SortMode>("value");

  // Take top 5 spots
  const topSpots = spots.slice(0, 5);

  return (
    <section className="px-6 md:px-12 mb-24">
      <div className="mb-8">
        <h2 className="text-xs uppercase tracking-[0.3em] text-tertiary font-bold mb-2">
          Algorithm Pick
        </h2>
        <h3 className="text-3xl font-headline font-bold">Best Holiday Value</h3>
        <p className="text-on-surface-variant mt-2 max-w-lg">
          Spots ranked by probability of 18kt+ days vs. average weekly
          accommodation &amp; flight costs.
        </p>
      </div>

      {/* Sort buttons */}
      <div className="flex flex-col sm:flex-row items-center gap-4 mb-6">
        <span className="text-[10px] uppercase tracking-widest font-bold text-outline">
          Sort By
        </span>
        <div className="flex flex-wrap gap-2">
          {(["value", "difficulty", "rating"] as const).map((mode) => (
            <button
              key={mode}
              onClick={() => setSortMode(mode)}
              className={`px-5 py-2 rounded-lg text-[10px] font-bold tracking-widest uppercase transition-all ${
                sortMode === mode
                  ? "border-2 border-primary bg-primary/10 text-primary"
                  : "border border-outline-variant/30 bg-surface-container-highest/20 text-on-surface-variant hover:bg-surface-container-highest/40"
              }`}
            >
              {mode === "value"
                ? "Trip Score"
                : mode === "difficulty"
                  ? "Difficulty"
                  : "User Rating"}
            </button>
          ))}
        </div>
      </div>

      <div className="rounded-2xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-separate" style={{ borderSpacing: "0 12px" }}>
            <thead>
              <tr className="text-[10px] uppercase tracking-widest text-tertiary font-bold">
                <th className="px-8 py-4 w-16">Rank</th>
                <th className="px-8 py-4">Destination</th>
                <th className="px-8 py-4">Profile</th>
                <th className="px-8 py-4">Trip Score</th>
                <th className="px-8 py-4">Trip Cost</th>
                {origin && <th className="px-8 py-4">Flight</th>}
                <th className="px-8 py-4 text-right">Value Rating</th>
              </tr>
            </thead>
            <tbody className="">
              {loading
                ? Array.from({ length: 3 }).map((_, i) => (
                    <tr key={i} className="animate-pulse bg-surface-container shadow-sm border border-outline-variant/10">
                      <td className="px-8 py-6 rounded-l-2xl">
                        <div className="h-5 w-8 bg-surface-container rounded" />
                      </td>
                      <td className="px-8 py-6">
                        <div className="h-5 w-32 bg-surface-container rounded" />
                      </td>
                      <td className="px-8 py-6">
                        <div className="h-5 w-20 bg-surface-container rounded" />
                      </td>
                      <td className="px-8 py-6">
                        <div className="h-5 w-24 bg-surface-container rounded" />
                      </td>
                      <td className="px-8 py-6">
                        <div className="h-5 w-16 bg-surface-container rounded" />
                      </td>
                      {origin && (
                        <td className="px-8 py-6">
                          <div className="h-5 w-20 bg-surface-container rounded" />
                        </td>
                      )}
                      <td className="px-8 py-6 rounded-r-2xl">
                        <div className="h-5 w-20 bg-surface-container rounded ml-auto" />
                      </td>
                    </tr>
                  ))
                : topSpots.map((ranked, i) => {
                    const skillLabel = getSkillLabel(ranked);
                    const tripCost = estimateTripCost(ranked);
                    const roiPercent = Math.min(
                      99,
                      Math.round(ranked.compositeScore * 1.2)
                    );
                    const simRating =
                      3.5 + (ranked.windScore / 100) * 1.5;

                    return (
                      <tr
                        key={ranked.spot.id}
                        className="bg-surface-container hover:bg-surface-container-high transition-colors group cursor-pointer shadow-sm border border-outline-variant/10"
                      >
                        <td
                          className={`px-8 py-6 rounded-l-2xl font-headline font-bold italic ${
                            i === 0 ? "text-primary" : "text-on-surface-variant"
                          }`}
                        >
                          #{String(i + 1).padStart(2, "0")}
                        </td>
                        <td className="px-8 py-6">
                          <Link
                            href={`/spots/${ranked.spot.id}`}
                            className="flex flex-col"
                          >
                            <span className="text-on-surface font-bold">
                              {ranked.spot.name}, {ranked.spot.country}
                            </span>
                            <div className="flex items-center gap-2 mt-1">
                              <StarRating
                                rating={Math.round(simRating * 10) / 10}
                              />
                              <span className="text-[10px] text-on-surface-variant">
                                {simRating.toFixed(1)}
                              </span>
                            </div>
                          </Link>
                        </td>
                        <td className="px-8 py-6">
                          <div className="flex flex-col">
                            <span
                              className={`text-[10px] font-bold uppercase ${getSkillColor(skillLabel)}`}
                            >
                              {skillLabel}
                            </span>
                            <span className="text-[10px] text-on-surface-variant">
                              Water:{" "}
                              {ranked.spot.conditions
                                .map(
                                  (c) =>
                                    c.charAt(0).toUpperCase() + c.slice(1)
                                )
                                .join("/")}
                            </span>
                          </div>
                        </td>
                        <td className="px-8 py-6">
                          <div className="flex items-center gap-3">
                            <span className="font-bold">
                              {(ranked.windScore / 10).toFixed(1)}
                            </span>
                            <div className="w-20 h-1 bg-surface-variant rounded-full overflow-hidden">
                              <div
                                className="h-full bg-primary"
                                style={{ width: `${ranked.windScore}%` }}
                              />
                            </div>
                          </div>
                        </td>
                        <td className="px-8 py-6 font-medium text-on-surface">
                          ${tripCost.toLocaleString()}
                        </td>
                        {origin && (
                          <td className="px-8 py-6">
                            <PriceCell
                              spot={ranked.spot}
                              origin={origin}
                              depart={depart ?? null}
                              returnDate={returnDate ?? null}
                            />
                          </td>
                        )}
                        <td className="px-8 py-6 text-right rounded-r-2xl">
                          <div className="flex justify-end">
                            <TripStarRating score={roiPercent / 20} showNumeric />
                          </div>
                        </td>
                      </tr>
                    );
                  })}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  );
}
