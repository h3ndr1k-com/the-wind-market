"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useMinDuration } from "@/hooks/useMinDuration";
import Link from "next/link";
import Image from "next/image";
import { getSpotImage } from "@/lib/spot-images";
import { StarRating } from "@/components/ui/star-rating";
import { ProgressBar } from "@/components/ui/progress-bar";
import { useSportMode } from "@/components/providers/sport-mode-provider";
import { useOriginAirport } from "@/hooks/useOriginAirport";
import { useResolvedOrigin } from "@/hooks/useResolvedOrigin";
import { buildTrendingFlightUrl } from "@/lib/affiliate-links";
import type { TrendingLiveCard } from "@/lib/trending-rank";
import {
  TRENDING_CARD_HEIGHT_CLASS,
  TRENDING_CARD_SCROLL_PX,
  TRENDING_CARD_WIDTH_CLASS,
} from "@/components/home/trending-card-layout";

const CLIENT_CACHE_KEY = "kite_trending_cache_v3";
const CLIENT_CACHE_TTL_MS = 24 * 60 * 60 * 1000;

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
      : "\u00a0";

  return (
    <div
      className={`spotlight-hover ${TRENDING_CARD_WIDTH_CLASS} ${TRENDING_CARD_HEIGHT_CLASS} glass-card rounded-2xl overflow-hidden group hover:bg-surface-container-high/50 transition-all duration-300 flex flex-col`}
    >
      <Link
        href={`/spots/${card.spotId}`}
        prefetch={false}
        className="flex flex-col flex-1 min-h-0"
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

        <div className="px-3 pt-2.5 pb-2 flex flex-col flex-1 min-h-0 text-left">
          <div className="h-[28px] flex items-center gap-1 flex-wrap overflow-hidden">
            <span className="text-[10px] text-on-surface-variant font-medium truncate">
              {card.country}
            </span>
            <span className="w-1 h-1 bg-outline-variant rounded-full shrink-0" />
            <span
              className={`text-[9px] uppercase font-bold shrink-0 ${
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
                <span className="text-[9px] uppercase font-bold text-primary shrink-0">
                  Beginner-friendly
                </span>
              </>
            )}
          </div>

          <h4 className="h-[38px] text-[15px] font-headline font-bold tracking-tight line-clamp-2 leading-[1.15]">
            {card.name}
          </h4>

          <div className="h-[14px] text-[9px] text-primary font-medium truncate">
            {siblingLine}
          </div>

          <div className="h-[14px] text-[9px] text-on-surface-variant uppercase tracking-widest truncate">
            Water:{" "}
            {card.conditions
              .map((c) => c.charAt(0).toUpperCase() + c.slice(1))
              .join(" & ")}
          </div>

          <div className="h-[16px] text-[10px] text-on-surface-variant truncate">
            {card.bestSeasonLabel ? (
              <>
                <span className="text-on-surface-variant/80">Best: </span>
                <span className="font-medium text-on-surface">
                  {card.bestSeasonLabel}
                </span>
              </>
            ) : (
              "\u00a0"
            )}
          </div>

          <div className="mt-auto flex items-center justify-between pt-2 border-t border-outline-variant/20">
            <div className="flex items-baseline gap-0.5">
              <span className="text-base font-bold font-headline">
                {Math.round(card.avgWindSpeedKts)}
              </span>
              <span className="text-[10px] text-on-surface-variant">kts</span>
            </div>
            <span className="text-[8px] text-on-surface-variant uppercase font-bold tracking-tighter">
              Next 7 days
            </span>
          </div>
        </div>
      </Link>

      <div className="px-3 pb-2.5 pt-0 shrink-0">
        <a
          href={flightUrl}
          target="_blank"
          rel="nofollow noopener noreferrer"
          onClick={(e) => e.stopPropagation()}
          className="flex items-center justify-center gap-1 w-full h-[34px] rounded-full border border-primary/40 bg-primary/10 px-2 text-[10px] font-bold uppercase tracking-wide text-primary hover:bg-primary/20 transition-colors"
        >
          <span className="material-symbols-outlined text-[14px]">flight</span>
          Check flights
        </a>
      </div>
    </div>
  );
}

function readClientCache(
  sport: string,
): { cards: TrendingLiveCard[]; computedAt: number } | null {
  try {
    const raw = sessionStorage.getItem(`${CLIENT_CACHE_KEY}:${sport}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as {
      cards?: TrendingLiveCard[];
      computedAt?: number;
    };
    if (!parsed.cards || !parsed.computedAt) return null;
    if (Date.now() - parsed.computedAt >= CLIENT_CACHE_TTL_MS) return null;
    return { cards: parsed.cards, computedAt: parsed.computedAt };
  } catch {
    return null;
  }
}

function writeClientCache(
  sport: string,
  cards: TrendingLiveCard[],
  computedAt: number,
): void {
  try {
    sessionStorage.setItem(
      `${CLIENT_CACHE_KEY}:${sport}`,
      JSON.stringify({ cards, computedAt }),
    );
  } catch {
    // quota / private mode — skip
  }
}

/** Homepage Trending: worldwide windiest spots from GET /api/trending (≥4★). */
export function TrendingSpots() {
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const { sportMode } = useSportMode();
  const { origin: hookOrigin } = useOriginAirport();
  const origin = useResolvedOrigin(hookOrigin);
  const [cards, setCards] = useState<TrendingLiveCard[] | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    const cached = readClientCache(sportMode);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- cache read before fetch
    setCards(cached?.cards ?? null);

    fetch(`/api/trending?sport=${encodeURIComponent(sportMode)}`, {
      signal: controller.signal,
    })
      .then(async (res) => {
        if (!res.ok) throw new Error(`API returned ${res.status}`);
        const json = (await res.json()) as {
          cards?: TrendingLiveCard[];
          computedAt?: number;
        };
        const next = json.cards ?? [];
        const computedAt = json.computedAt ?? Date.now();
        setCards(next);
        writeClientCache(sportMode, next, computedAt);
      })
      .catch((err) => {
        if (controller.signal.aborted) return;
        if (!cached) setCards([]);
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
        className="flex items-stretch overflow-x-auto gap-3 px-6 md:px-12 no-scrollbar pb-4 min-h-[308px]"
      >
        {holdForData ? (
          <div className="w-full min-h-[308px] flex items-center justify-center px-6">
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
