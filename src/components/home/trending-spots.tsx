"use client";

import { useMemo, useRef } from "react";
import Link from "next/link";
import Image from "next/image";
import { RankedSpot } from "@/types";
import { degreesToCardinal } from "@/lib/utils";
import { getSpotImage } from "@/lib/spot-images";
import { calculateWindValueScore, kiteableHoursPct } from "@/lib/scoring";
import { StarRating } from "@/components/ui/star-rating";

interface TrendingSpotsProps {
  spots: RankedSpot[];
  loading: boolean;
  origin?: string;
}

// Only spots at or above this sustained wind threshold are eligible for the
// trending row — matches how most kite surfers think about "worth traveling
// for." Adjust in lockstep with SPORT_CONFIG thresholds if that file changes.
const MIN_TRENDING_WIND_KTS = 15;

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

function SkeletonCard() {
  return (
    <div className="min-w-[280px] md:min-w-[320px] glass-card rounded-2xl overflow-hidden animate-pulse">
      <div className="h-40 w-full bg-surface-container-low" />
      <div className="p-6 pt-5">
        <div className="mb-4">
          <div className="h-3 w-24 bg-surface-container-low rounded mb-2" />
          <div className="h-7 w-36 bg-surface-container-low rounded" />
        </div>
        <div className="flex items-center justify-between pt-4 border-t border-outline-variant/20">
          <div className="h-6 w-16 bg-surface-container-low rounded" />
          <div className="h-6 w-20 bg-surface-container-low rounded" />
        </div>
      </div>
    </div>
  );
}

interface TrendingCardProps {
  ranked: RankedSpot;
  index: number;
}

function TrendingCard({ ranked, index }: TrendingCardProps) {
  // Home page is wind-first. Flight prices belong on /deals — fetching them
  // here previously cost up to 20 parallel debounced requests on every land,
  // hammering the rate limiter for data the card couldn't even highlight
  // until both wind + price had resolved.
  const skillLabel = getSkillLabel(ranked);

  // Canonical 1.0–5.0 Wind Value Score (same metric as deals page). With no
  // flight cost on the home page, calculateWindValueScore falls back to wind
  // quality alone — exactly what we want here.
  const windValueScore = useMemo(
    () =>
      calculateWindValueScore({
        avgWindKts: ranked.avgWindSpeedKts,
        rideableHoursPct: kiteableHoursPct(ranked.forecast, 12),
        kiteableDaysPct: ranked.kiteableDaysPct,
      }),
    [ranked.avgWindSpeedKts, ranked.forecast, ranked.kiteableDaysPct],
  );

  return (
    <Link
      href={`/spots/${ranked.spot.id}`}
      className="spotlight-hover min-w-[280px] md:min-w-[320px] glass-card rounded-2xl overflow-hidden group cursor-pointer hover:bg-surface-container-high/50 transition-all duration-300 flex flex-col"
    >
      <div className="relative h-40 w-full bg-surface-container-low">
        <Image
          src={getSpotImage(ranked.spot.id)}
          alt={`${ranked.spot.name}, ${ranked.spot.country}`}
          fill
          sizes="(max-width: 768px) 280px, 320px"
          className="object-cover"
        />
        <div className="absolute inset-0 bg-gradient-to-t from-black/40 via-transparent to-black/10" />
        <div className="absolute top-3 left-3">
          <div className="w-9 h-9 bg-surface-container/80 backdrop-blur-sm rounded-lg flex items-center justify-center text-primary">
            <span className="material-symbols-outlined text-[20px]">
              {getSpotIcon(index)}
            </span>
          </div>
        </div>
        <div className="absolute top-3 right-3">
          <div className="px-2.5 py-1.5 rounded-full bg-surface-container/80 backdrop-blur-sm">
            <StarRating
              score={windValueScore.stars}
              size="xs"
              showNumeric
            />
          </div>
        </div>
      </div>

      <div className="p-6 pt-5 flex-1 flex flex-col">
        <div className="mb-4">
          <div className="flex items-center gap-2 mb-1">
            <span className="text-xs text-on-surface-variant font-medium">
              {ranked.spot.country}
            </span>
            <span className="w-1 h-1 bg-outline-variant rounded-full" />
            <span
              className={`text-[10px] uppercase font-bold ${
                skillLabel === "Expert"
                  ? "text-tertiary"
                  : skillLabel === "Beginner"
                    ? "text-primary"
                    : "text-primary-fixed-dim"
              }`}
            >
              {skillLabel}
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

        <div className="flex items-center justify-between pt-4 border-t border-outline-variant/20">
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
      </div>
    </Link>
  );
}

export function TrendingSpots({
  spots,
  loading,
  origin,
}: TrendingSpotsProps) {
  const scrollContainerRef = useRef<HTMLDivElement>(null);

  // Strong wind is the only filter on the home page. Flight-deal filtering
  // is /deals territory; doing it here cost a per-card price fetch that
  // dominated first-paint latency.
  // Then rank by Wind Value Score (descending) so the row leads with the
  // highest-scoring spots — same metric the card badge displays.
  const qualified = useMemo(() => {
    return spots
      .filter((r) => r.avgWindSpeedKts >= MIN_TRENDING_WIND_KTS)
      .map((r) => ({
        ranked: r,
        score: calculateWindValueScore({
          avgWindKts: r.avgWindSpeedKts,
          rideableHoursPct: kiteableHoursPct(r.forecast, 12),
          kiteableDaysPct: r.kiteableDaysPct,
        }).stars,
      }))
      .sort((a, b) => b.score - a.score)
      .map((x) => x.ranked);
  }, [spots]);

  const scroll = (direction: "left" | "right") => {
    if (scrollContainerRef.current) {
      const { scrollLeft } = scrollContainerRef.current;
      // Roughly the width of one card (320px) + gap (24px)
      const scrollAmount = 344;
      const scrollTo =
        direction === "left"
          ? scrollLeft - scrollAmount
          : scrollLeft + scrollAmount;
      scrollContainerRef.current.scrollTo({
        left: scrollTo,
        behavior: "smooth",
      });
    }
  };

  return (
    <section className="mb-24">
      <div className="px-6 md:px-12 flex justify-between items-end mb-8">
        <div>
          <h2 className="text-xs uppercase tracking-[0.3em] text-tertiary font-bold mb-2">
            Live Conditions
          </h2>
          <h3 className="text-3xl font-headline font-bold">Trending Spots</h3>
          <p className="text-sm text-on-surface-variant mt-1">
            {origin
              ? `15+ kt wind right now — flight deals on the deals page`
              : "15+ kt wind right now"}
          </p>
        </div>
        <div className="flex gap-2">
          <button
            onClick={() => scroll("left")}
            className="w-10 h-10 rounded-full border border-outline-variant/20 flex items-center justify-center hover:bg-surface-container-high transition-colors"
          >
            <span className="material-symbols-outlined">chevron_left</span>
          </button>
          <button
            onClick={() => scroll("right")}
            className="w-10 h-10 rounded-full border border-outline-variant/20 flex items-center justify-center hover:bg-surface-container-high transition-colors"
          >
            <span className="material-symbols-outlined">chevron_right</span>
          </button>
        </div>
      </div>

      <div
        ref={scrollContainerRef}
        className="flex overflow-x-auto gap-6 px-6 md:px-12 no-scrollbar pb-4"
      >
        {loading ? (
          Array.from({ length: 3 }).map((_, i) => <SkeletonCard key={i} />)
        ) : qualified.length === 0 ? (
          <div className="text-sm text-on-surface-variant px-2">
            No spots at 15+ kts right now. Check back in a few hours.
          </div>
        ) : (
          qualified.map((ranked, i) => (
            <TrendingCard
              key={ranked.spot.id}
              ranked={ranked}
              index={i}
            />
          ))
        )}
      </div>
    </section>
  );
}
