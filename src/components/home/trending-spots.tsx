"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useMinDuration } from "@/hooks/useMinDuration";
import Link from "next/link";
import Image from "next/image";
import type { RankedSpot } from "@/types";
import { getSpotImage } from "@/lib/spot-images";
import { StarRating } from "@/components/ui/star-rating";
import { ProgressBar } from "@/components/ui/progress-bar";
import { useSportMode } from "@/components/providers/sport-mode-provider";
import type { TrendingLiveCard } from "@/lib/trending-rank";

function getSpotIcon(index: number): string {
  const icons = ["air", "waves", "sunny"];
  return icons[index % icons.length];
}

function getSkillLabel(skillLevels: RankedSpot["spot"]["skillLevels"]): string {
  if (skillLevels.includes("advanced")) return "Expert";
  if (skillLevels.includes("intermediate")) return "Intermediate";
  return "Beginner";
}

interface TrendingCardProps {
  spotId: string;
  name: string;
  country: string;
  skillLevels: RankedSpot["spot"]["skillLevels"];
  conditions: RankedSpot["spot"]["conditions"];
  index: number;
  displayKts: number | null;
  windCaption: string;
  score: number | null;
  siblings: string[];
}

export function TrendingCard({
  spotId,
  name,
  country,
  skillLevels,
  conditions,
  index,
  score,
  displayKts,
  windCaption,
  siblings,
}: TrendingCardProps) {
  const skillLabel = getSkillLabel(skillLevels);

  return (
    <Link
      href={`/spots/${spotId}`}
      prefetch={false}
      className="spotlight-hover w-[280px] md:w-[320px] shrink-0 h-[440px] glass-card rounded-2xl overflow-hidden group cursor-pointer hover:bg-surface-container-high/50 transition-all duration-300 flex flex-col"
    >
      <div className="relative h-40 w-full bg-surface-container-low">
        <Image
          src={getSpotImage(spotId)}
          alt={`${name}, ${country}`}
          fill
          sizes="(max-width: 768px) 280px, 320px"
          priority={index === 0}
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
            {score != null ? (
              <StarRating score={score} size="xs" showNumeric />
            ) : (
              <span className="text-[12px] text-on-surface-variant">—</span>
            )}
          </div>
        </div>
      </div>

      <div className="px-6 pt-5 pb-3 flex flex-col flex-1 min-h-0">
        <div className="mb-4 flex-1 min-h-0 overflow-hidden">
          <div className="flex items-center gap-2 mb-1">
            <span className="text-xs text-on-surface-variant font-medium">
              {country}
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
          <h4 className="text-2xl font-headline font-bold tracking-tight line-clamp-2 min-h-[4rem]">
            {name}
          </h4>
          <div className="text-[11px] text-primary font-medium mt-1 min-h-[16px]">
            {siblings.length > 0
              ? `+ ${siblings.length === 1 ? siblings[0] : `${siblings.length} more spots`}`
              : ""}
          </div>
          <div className="text-[10px] text-on-surface-variant uppercase tracking-widest mt-1">
            Water:{" "}
            {conditions
              .map((c) => c.charAt(0).toUpperCase() + c.slice(1))
              .join(" & ")}
          </div>
        </div>

        <div className="flex items-center justify-between pt-4 border-t border-outline-variant/20">
          <div className="flex items-baseline gap-1">
            <span className="text-xl font-bold font-headline">
              {displayKts != null ? Math.round(displayKts) : "—"}
            </span>
            <span className="text-xs text-on-surface-variant">kts</span>
          </div>
          <span className="text-[10px] text-on-surface-variant uppercase font-bold tracking-tighter">
            {windCaption}
          </span>
        </div>
      </div>
    </Link>
  );
}

/** Homepage Trending: worldwide windiest spots from GET /api/trending (≥4★). */
export function TrendingSpots() {
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const { sportMode } = useSportMode();
  const [cards, setCards] = useState<TrendingLiveCard[] | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    // Reset so sport toggles show loading instead of stale cards.
    // eslint-disable-next-line react-hooks/set-state-in-effect -- async fetch reset
    setCards(null);
    fetch(`/api/trending?sport=${encodeURIComponent(sportMode)}`, {
      signal: controller.signal,
    })
      .then(async (res) => {
        if (!res.ok) throw new Error(`API returned ${res.status}`);
        const json = (await res.json()) as { cards?: TrendingLiveCard[] };
        setCards(json.cards ?? []);
      })
      .catch((err) => {
        if (controller.signal.aborted) return;
        setCards([]);
        console.error("Trending fetch failed:", err);
      });
    return () => controller.abort();
  }, [sportMode]);

  const ranked = useMemo(() => cards ?? [], [cards]);
  const loading = cards === null;
  const holdForData = useMinDuration(loading, 400) && ranked.length === 0;

  const scroll = (direction: "left" | "right") => {
    if (scrollContainerRef.current) {
      const { scrollLeft } = scrollContainerRef.current;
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
            Live Worldwide Wind
          </h2>
          <h3 className="text-3xl font-headline font-bold">Trending Spots</h3>
          <p className="text-sm text-on-surface-variant mt-1">
            The windiest spots right now
          </p>
        </div>
        <div className="flex gap-2">
          <button
            onClick={() => scroll("left")}
            aria-label="Scroll trending spots left"
            className="w-10 h-10 rounded-full border border-outline-variant/20 flex items-center justify-center hover:bg-surface-container-high transition-colors"
          >
            <span className="material-symbols-outlined">chevron_left</span>
          </button>
          <button
            onClick={() => scroll("right")}
            aria-label="Scroll trending spots right"
            className="w-10 h-10 rounded-full border border-outline-variant/20 flex items-center justify-center hover:bg-surface-container-high transition-colors"
          >
            <span className="material-symbols-outlined">chevron_right</span>
          </button>
        </div>
      </div>

      <div
        ref={scrollContainerRef}
        className="flex items-start overflow-x-auto gap-6 px-6 md:px-12 no-scrollbar pb-4 min-h-[340px]"
      >
        {holdForData ? (
          <div className="w-full min-h-[340px] flex items-center justify-center px-6">
            <ProgressBar value={0.6} label="Loading trending spots…" />
          </div>
        ) : ranked.length === 0 ? (
          <div className="text-sm text-on-surface-variant px-2">
            Trending spots are being refreshed. Check back shortly.
          </div>
        ) : (
          ranked.map((card, i) => (
            <TrendingCard
              key={card.destinationId}
              spotId={card.spotId}
              name={card.name}
              country={card.country}
              skillLevels={card.skillLevels}
              conditions={card.conditions}
              index={i}
              score={card.windValueStars}
              displayKts={card.avgWindSpeedKts}
              windCaption="Next 7 days"
              siblings={card.siblingNames}
            />
          ))
        )}
      </div>
    </section>
  );
}
