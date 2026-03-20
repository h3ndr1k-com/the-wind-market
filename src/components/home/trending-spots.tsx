"use client";

import Link from "next/link";
import { RankedSpot } from "@/types";
import { degreesToCardinal } from "@/lib/utils";

interface TrendingSpotsProps {
  spots: RankedSpot[];
  loading: boolean;
}

function getWindDirectionLabel(deg: number): string {
  const cardinal = degreesToCardinal(deg);
  if (["N", "S"].includes(cardinal)) return "On-Shore";
  if (["E", "W"].includes(cardinal)) return "Off-Shore";
  if (cardinal.includes("N") && cardinal.includes("E")) return "Side-On";
  if (cardinal.includes("S") && cardinal.includes("W")) return "Side";
  return "Side-On";
}

function getWindRotation(deg: number): string {
  return `rotate(${deg}deg)`;
}

function getSpotIcon(index: number): string {
  const icons = ["air", "waves", "sunny"];
  return icons[index % icons.length];
}

function getSkillLabel(spot: RankedSpot): string {
  const levels = spot.spot.skillLevels;
  if (levels.includes("advanced")) return "Expert";
  if (levels.includes("intermediate")) return "Intermediate";
  return "Beginner";
}

function getScoreColor(score: number): string {
  if (score >= 80) return "bg-tertiary-container/20 text-tertiary-fixed-dim";
  if (score >= 60) return "bg-primary-container/20 text-primary";
  return "bg-surface-container-highest/40 text-on-surface-variant";
}

function getScoreDotColor(score: number): string {
  if (score >= 80) return "bg-tertiary-fixed-dim";
  return "bg-primary";
}

function SkeletonCard() {
  return (
    <div className="min-w-[280px] md:min-w-[320px] glass-card rounded-2xl p-6 animate-pulse">
      <div className="flex justify-between items-start mb-10">
        <div className="w-12 h-12 bg-surface-container-low rounded-xl" />
        <div className="w-20 h-6 bg-surface-container-low rounded-full" />
      </div>
      <div className="mb-4">
        <div className="h-3 w-24 bg-surface-container-low rounded mb-2" />
        <div className="h-7 w-36 bg-surface-container-low rounded" />
      </div>
      <div className="flex items-center justify-between pt-4 border-t border-outline-variant/10">
        <div className="h-6 w-16 bg-surface-container-low rounded" />
        <div className="h-6 w-20 bg-surface-container-low rounded" />
      </div>
    </div>
  );
}

export function TrendingSpots({ spots, loading }: TrendingSpotsProps) {
  return (
    <section className="mb-24">
      <div className="px-6 md:px-12 flex justify-between items-end mb-8">
        <div>
          <h2 className="text-xs uppercase tracking-[0.3em] text-tertiary font-bold mb-2">
            Live Conditions
          </h2>
          <h3 className="text-3xl font-headline font-bold">Trending Spots</h3>
        </div>
        <div className="flex gap-2">
          <button className="w-10 h-10 rounded-full border border-outline-variant/20 flex items-center justify-center hover:bg-surface-container-high transition-colors">
            <span className="material-symbols-outlined">chevron_left</span>
          </button>
          <button className="w-10 h-10 rounded-full border border-outline-variant/20 flex items-center justify-center hover:bg-surface-container-high transition-colors">
            <span className="material-symbols-outlined">chevron_right</span>
          </button>
        </div>
      </div>

      <div className="flex overflow-x-auto gap-6 px-6 md:px-12 no-scrollbar pb-4">
        {loading
          ? Array.from({ length: 3 }).map((_, i) => <SkeletonCard key={i} />)
          : spots.map((ranked, i) => (
              <Link
                key={ranked.spot.id}
                href={`/spots/${ranked.spot.id}`}
                className="min-w-[280px] md:min-w-[320px] glass-card rounded-2xl p-6 group cursor-pointer hover:bg-surface-container-high/50 transition-all duration-300"
              >
                <div className="flex justify-between items-start mb-10">
                  <div className="w-12 h-12 bg-surface-container-low rounded-xl flex items-center justify-center text-primary">
                    <span className="material-symbols-outlined">
                      {getSpotIcon(i)}
                    </span>
                  </div>
                  <div className="flex flex-col items-end gap-1">
                    <div
                      className={`px-3 py-1 rounded-full text-[10px] font-bold tracking-widest uppercase flex items-center gap-1 ${getScoreColor(ranked.windScore)}`}
                    >
                      <span
                        className={`w-1.5 h-1.5 rounded-full ${getScoreDotColor(ranked.windScore)}`}
                      />
                      Score {(ranked.windScore / 10).toFixed(1)}
                    </div>
                  </div>
                </div>

                <div className="mb-4">
                  <div className="flex items-center gap-2 mb-1">
                    <span className="text-xs text-on-surface-variant font-medium">
                      {ranked.spot.country}
                    </span>
                    <span className="w-1 h-1 bg-outline-variant rounded-full" />
                    <span
                      className={`text-[10px] uppercase font-bold ${
                        getSkillLabel(ranked) === "Expert"
                          ? "text-tertiary"
                          : getSkillLabel(ranked) === "Beginner"
                            ? "text-primary"
                            : "text-primary-fixed-dim"
                      }`}
                    >
                      {getSkillLabel(ranked)}
                    </span>
                  </div>
                  <h4 className="text-2xl font-headline font-bold tracking-tight">
                    {ranked.spot.name}
                  </h4>
                  <div className="text-[10px] text-on-surface-variant uppercase tracking-widest mt-1">
                    Water:{" "}
                    {ranked.spot.conditions
                      .map((c) => c.charAt(0).toUpperCase() + c.slice(1))
                      .join(" & ")}
                  </div>
                </div>

                <div className="flex items-center justify-between pt-4 border-t border-outline-variant/10">
                  <div className="flex items-baseline gap-1">
                    <span className="text-xl font-bold font-headline">
                      {Math.round(ranked.avgWindSpeedKts)}
                    </span>
                    <span className="text-xs text-on-surface-variant">kts</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="text-[10px] text-on-surface-variant uppercase font-bold tracking-tighter">
                      {getWindDirectionLabel(ranked.dominantDirection)}
                    </span>
                    <span
                      className="material-symbols-outlined text-primary"
                      style={{
                        transform: getWindRotation(ranked.dominantDirection),
                      }}
                    >
                      navigation
                    </span>
                  </div>
                </div>
              </Link>
            ))}
      </div>
    </section>
  );
}
