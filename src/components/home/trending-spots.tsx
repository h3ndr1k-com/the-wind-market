"use client";

import { useRef } from "react";
import Link from "next/link";
import Image from "next/image";
import { RankedSpot } from "@/types";
import { degreesToCardinal } from "@/lib/utils";
import { getSpotImage } from "@/lib/spot-images";
import { useFlightPrice } from "@/hooks/useFlightPrice";
import { isFlightDeal } from "@/lib/flight-deal";

interface TrendingSpotsProps {
  spots: RankedSpot[];
  loading: boolean;
  origin?: string;
  depart?: string | null;
  returnDate?: string | null;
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
  origin?: string;
  depart?: string | null;
  returnDate?: string | null;
}

function TrendingCard({ ranked, index, origin, depart, returnDate }: TrendingCardProps) {
  // Fetch price only when an origin is set. When origin is empty, the hook
  // returns null and we fall through to wind-only rendering.
  const { price, loading: priceLoading } = useFlightPrice({
    origin: origin || null,
    destination: ranked.spot.nearestAirport,
    depart: depart ?? null,
    returnDate: returnDate ?? null,
  });

  // Rideable-hour count across the loaded forecast. Using the canonical 12-kt
  // kiteable threshold keeps this consistent with scoring.ts / LeaderboardRow.
  const kiteableHours = ranked.forecast.filter((h) => h.windSpeedKts >= 12).length;
  const priceEur = price ? parseFloat(price.amount) : null;

  // When an origin is set we enforce both filters. While the price request is
  // in flight we keep the card rendered (skeleton-like) so the row doesn't
  // jitter as deals resolve one-by-one.
  if (origin && !priceLoading) {
    if (!isFlightDeal(priceEur, kiteableHours)) return null;
  }

  return (
    <Link
      href={`/spots/${ranked.spot.id}`}
      className="min-w-[280px] md:min-w-[320px] glass-card rounded-2xl overflow-hidden group cursor-pointer hover:bg-surface-container-high/50 transition-all duration-300 flex flex-col"
    >
      <div className="relative h-40 w-full bg-surface-container-low">
        <Image
          src={getSpotImage(ranked.spot.locationSlug)}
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

      <div className="p-6 pt-5 flex-1 flex flex-col">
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

        <div className="flex items-center justify-between pt-4 border-t border-outline-variant/20">
          <div className="flex items-baseline gap-1">
            <span className="text-xl font-bold font-headline">
              {Math.round(ranked.avgWindSpeedKts)}
            </span>
            <span className="text-xs text-on-surface-variant">kts</span>
          </div>
          {priceEur != null ? (
            <div className="flex items-baseline gap-1 text-tertiary-fixed-dim">
              <span className="text-[10px] uppercase font-bold tracking-tighter">
                from
              </span>
              <span className="text-sm font-bold font-headline">
                €{Math.round(priceEur)}
              </span>
            </div>
          ) : (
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
          )}
        </div>
      </div>
    </Link>
  );
}

export function TrendingSpots({
  spots,
  loading,
  origin,
  depart,
  returnDate,
}: TrendingSpotsProps) {
  const scrollContainerRef = useRef<HTMLDivElement>(null);

  // Wind filter runs unconditionally — strong wind is the base requirement.
  // Flight-deal filter runs inside TrendingCard when an origin is set.
  const qualified = spots.filter(
    (r) => r.avgWindSpeedKts >= MIN_TRENDING_WIND_KTS,
  );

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
              ? `15+ kt wind with flight deals from ${origin.toUpperCase()}`
              : "15+ kt wind right now — set a home airport to see deals"}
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
              origin={origin}
              depart={depart}
              returnDate={returnDate}
            />
          ))
        )}
      </div>
    </section>
  );
}
