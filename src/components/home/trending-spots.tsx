"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import Image from "next/image";
import { getSpotImage } from "@/lib/spot-images";
import { StarRating } from "@/components/ui/star-rating";
import { useOriginAirport } from "@/hooks/useOriginAirport";
import { useResolvedOrigin } from "@/hooks/useResolvedOrigin";
import { useSportMode } from "@/components/providers/sport-mode-provider";
import { buildTrendingFlightUrl } from "@/lib/affiliate-links";
import type { TrendingLiveCard } from "@/lib/trending-rank";
import {
  TRENDING_CARD_HEIGHT_CLASS,
  TRENDING_CARD_SCROLL_PX,
  TRENDING_CARD_WIDTH_CLASS,
  TRENDING_ROW_MIN_HEIGHT_CLASS,
} from "@/components/home/trending-card-layout";

function getSpotIcon(index: number): string {
  const icons = ["air", "waves", "sunny"];
  return icons[index % icons.length];
}

function getSkillLabel(skillLevels: TrendingLiveCard["skillLevels"]): string {
  if (skillLevels.includes("advanced")) return "Expert";
  if (skillLevels.includes("intermediate")) return "Intermediate";
  return "Beginner";
}

interface TrendingCardProps {
  card: TrendingLiveCard;
  index: number;
  origin: string;
}

export function TrendingCard({ card, index, origin }: TrendingCardProps) {
  const skillLabel = getSkillLabel(card.skillLevels);
  const flightUrl = buildTrendingFlightUrl({
    origin: origin || undefined,
    destination: card.nearestAirport,
  });
  const siblingLine =
    card.siblingNames.length > 0
      ? `+ ${card.siblingNames.length === 1 ? card.siblingNames[0] : `${card.siblingNames.length} more spots`}`
      : null;

  return (
    <div
      className={`spotlight-hover ${TRENDING_CARD_WIDTH_CLASS} ${TRENDING_CARD_HEIGHT_CLASS} glass-card rounded-2xl overflow-hidden group hover:bg-surface-container-high/50 transition-all duration-300 flex flex-col`}
    >
      <Link
        href={`/spots/${card.spotId}`}
        prefetch={false}
        className="flex flex-col flex-1 min-h-0"
        aria-label={`Check spot: ${card.name}`}
      >
        <div className="relative h-[88px] w-full shrink-0 bg-surface-container-low">
          <Image
            src={getSpotImage(card.spotId)}
            alt={`${card.name}, ${card.country}`}
            fill
            sizes="208px"
            priority={index === 0}
            className="object-cover"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-black/50 via-transparent to-black/10" />
          <div className="absolute top-1.5 left-1.5">
            <div className="w-7 h-7 bg-surface-container/80 backdrop-blur-sm rounded-md flex items-center justify-center text-primary">
              <span className="material-symbols-outlined text-[16px]">
                {getSpotIcon(index)}
              </span>
            </div>
          </div>
          <div className="absolute top-1.5 right-1.5">
            <div className="px-1.5 py-1 rounded-full bg-surface-container/80 backdrop-blur-sm">
              <StarRating score={card.windValueStars} size="xs" showNumeric />
            </div>
          </div>
        </div>

        <div className="px-3 pt-3 pb-2 flex flex-col flex-1 min-h-0 text-left gap-1">
          <div className="flex items-center gap-1.5 flex-wrap">
            <span className="text-xs text-on-surface-variant font-semibold truncate">
              {card.country}
            </span>
            <span className="w-1 h-1 bg-outline-variant rounded-full shrink-0" />
            <span
              className={`text-[10px] uppercase font-bold shrink-0 ${
                skillLabel === "Expert"
                  ? "text-tertiary"
                  : skillLabel === "Beginner"
                    ? "text-primary"
                    : "text-primary-fixed-dim"
              }`}
            >
              {skillLabel}
            </span>
            {card.beginnerFriendly && skillLabel !== "Beginner" && (
              <>
                <span className="w-1 h-1 bg-outline-variant rounded-full shrink-0" />
                <span className="text-[10px] uppercase font-bold text-primary shrink-0">
                  Beginner-friendly
                </span>
              </>
            )}
          </div>

          <h4 className="text-[17px] font-headline font-bold tracking-tight line-clamp-2 leading-snug">
            {card.name}
          </h4>

          <div className="text-[10px] text-on-surface-variant uppercase tracking-widest truncate">
            Water:{" "}
            {card.conditions
              .map((c) => c.charAt(0).toUpperCase() + c.slice(1))
              .join(" & ")}
          </div>

          <div className="text-[11px] text-primary font-medium truncate">
            Rideable now
          </div>

          {siblingLine && (
            <div className="text-[11px] text-primary font-medium truncate">
              {siblingLine}
            </div>
          )}

          <div className="mt-auto flex items-center justify-between pt-2 border-t border-outline-variant/20">
            <div className="flex items-baseline gap-0.5">
              <span className="text-lg font-bold font-headline leading-none">
                {Math.round(card.avgWindSpeedKts)}
              </span>
              <span className="text-[11px] text-on-surface-variant">kts</span>
            </div>
            <span className="text-[11px] text-on-surface-variant uppercase font-bold tracking-wide">
              3-day avg
            </span>
          </div>
        </div>
      </Link>

      <div className="px-3 pb-2.5 pt-0 shrink-0 flex flex-col gap-1.5">
        <Link
          href={`/spots/${card.spotId}`}
          prefetch={false}
          className="flex items-center justify-center gap-1 w-full h-[30px] rounded-full border border-outline-variant/40 bg-surface-container/40 px-2 text-[10px] font-bold uppercase tracking-wide text-on-surface hover:bg-surface-container-high transition-colors"
        >
          Check spot
        </Link>
        <a
          href={flightUrl}
          target="_blank"
          rel="nofollow noopener noreferrer"
          onClick={(e) => e.stopPropagation()}
          className="flex items-center justify-center gap-1 w-full h-[30px] rounded-full border border-primary/40 bg-primary/10 px-2 text-[10px] font-bold uppercase tracking-wide text-primary hover:bg-primary/20 transition-colors"
        >
          <span className="material-symbols-outlined text-[14px]">flight</span>
          Check flights
        </a>
      </div>
    </div>
  );
}

const SECTION_EYEBROW = "Worldwide Rideable Wind";
const SECTION_TITLE = "Trending Spots";
const SECTION_SUBTITLE = "Windiest spots for the next 3 days";

export function TrendingSpotsHeader({
  onScrollLeft,
  onScrollRight,
}: {
  onScrollLeft?: () => void;
  onScrollRight?: () => void;
}) {
  return (
    <div className="px-6 md:px-12 flex justify-between items-end mb-8">
      <div>
        <h2 className="text-xs uppercase tracking-[0.3em] text-tertiary font-bold mb-2">
          {SECTION_EYEBROW}
        </h2>
        <h3 className="text-3xl font-headline font-bold">{SECTION_TITLE}</h3>
        <p className="text-sm text-on-surface-variant mt-1">{SECTION_SUBTITLE}</p>
      </div>
      <div className="flex gap-2">
        <button
          type="button"
          onClick={onScrollLeft}
          aria-label="Scroll trending spots left"
          className="w-10 h-10 rounded-full border border-outline-variant/20 flex items-center justify-center hover:bg-surface-container-high transition-colors"
        >
          <span className="material-symbols-outlined">chevron_left</span>
        </button>
        <button
          type="button"
          onClick={onScrollRight}
          aria-label="Scroll trending spots right"
          className="w-10 h-10 rounded-full border border-outline-variant/20 flex items-center justify-center hover:bg-surface-container-high transition-colors"
        >
          <span className="material-symbols-outlined">chevron_right</span>
        </button>
      </div>
    </div>
  );
}

/** Homepage Trending: persisted 3-day rideable scan — no Open-Meteo on paint. */
export function TrendingSpots({ cards }: { cards: TrendingLiveCard[] }) {
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const { origin: hookOrigin } = useOriginAirport();
  const origin = useResolvedOrigin(hookOrigin);
  const { sportMode } = useSportMode();
  const [ranked, setRanked] = useState(cards);

  useEffect(() => {
    setRanked(cards);
  }, [cards]);

  useEffect(() => {
    if (sportMode === "kite") {
      setRanked(cards);
      return;
    }
    let cancelled = false;
    fetch(`/api/trending?sport=${sportMode}`)
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { cards?: TrendingLiveCard[] } | null) => {
        if (cancelled || !Array.isArray(data?.cards)) return;
        setRanked(data.cards);
      })
      .catch(() => {
        /* keep SSR kite cards */
      });
    return () => {
      cancelled = true;
    };
  }, [sportMode, cards]);

  const scroll = (direction: "left" | "right") => {
    if (scrollContainerRef.current) {
      const { scrollLeft } = scrollContainerRef.current;
      const scrollTo =
        direction === "left"
          ? scrollLeft - TRENDING_CARD_SCROLL_PX
          : scrollLeft + TRENDING_CARD_SCROLL_PX;
      scrollContainerRef.current.scrollTo({
        left: scrollTo,
        behavior: "smooth",
      });
    }
  };

  return (
    <section className="mb-24" data-trending-source="live">
      <TrendingSpotsHeader
        onScrollLeft={() => scroll("left")}
        onScrollRight={() => scroll("right")}
      />

      <div
        ref={scrollContainerRef}
        className={`flex items-stretch overflow-x-auto gap-3 px-6 md:px-12 no-scrollbar pb-4 ${TRENDING_ROW_MIN_HEIGHT_CLASS}`}
      >
        {ranked.length === 0 ? (
          <div className="text-sm text-on-surface-variant px-2">
            Trending spots update every 3 days from live wind.
          </div>
        ) : (
          ranked.map((card, i) => (
            <TrendingCard
              key={card.destinationId}
              card={card}
              index={i}
              origin={origin}
            />
          ))
        )}
      </div>
    </section>
  );
}
