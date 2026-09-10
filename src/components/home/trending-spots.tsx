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
import { buildTrendingFlightUrl } from "@/lib/affiliate-links";
import type { TrendingLiveCard } from "@/lib/trending-rank";

const CLIENT_CACHE_KEY = "kite_trending_cache_v1";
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

  return (
    <div className="spotlight-hover w-[220px] sm:w-[240px] shrink-0 glass-card rounded-2xl overflow-hidden group hover:bg-surface-container-high/50 transition-all duration-300 flex flex-col">
      <Link
        href={`/spots/${card.spotId}`}
        prefetch={false}
        className="flex flex-col flex-1 min-h-0"
      >
        <div className="relative h-28 w-full bg-surface-container-low">
          <Image
            src={getSpotImage(card.spotId)}
            alt={`${card.name}, ${card.country}`}
            fill
            sizes="(max-width: 640px) 220px, 240px"
            priority={index === 0}
            className="object-cover"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-black/50 via-transparent to-black/10" />
          <div className="absolute top-2 left-2">
            <div className="w-8 h-8 bg-surface-container/80 backdrop-blur-sm rounded-lg flex items-center justify-center text-primary">
              <span className="material-symbols-outlined text-[18px]">
                {getSpotIcon(index)}
              </span>
            </div>
          </div>
          <div className="absolute top-2 right-2">
            <div className="px-2 py-1 rounded-full bg-surface-container/80 backdrop-blur-sm">
              <StarRating score={card.windValueStars} size="xs" showNumeric />
            </div>
          </div>
        </div>

        <div className="px-4 pt-3 pb-2 flex flex-col gap-1.5">
          <div className="flex items-center gap-1.5 flex-wrap">
            <span className="text-[11px] text-on-surface-variant font-medium">
              {card.country}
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
            {card.beginnerFriendly && skillLabel !== "Beginner" && (
              <>
                <span className="w-1 h-1 bg-outline-variant rounded-full" />
                <span className="text-[10px] uppercase font-bold text-primary">
                  Beginner-friendly
                </span>
              </>
            )}
          </div>

          <h4 className="text-lg font-headline font-bold tracking-tight line-clamp-2 leading-tight">
            {card.name}
          </h4>

          {card.siblingNames.length > 0 && (
            <div className="text-[10px] text-primary font-medium">
              +{" "}
              {card.siblingNames.length === 1
                ? card.siblingNames[0]
                : `${card.siblingNames.length} more spots`}
            </div>
          )}

          <div className="text-[10px] text-on-surface-variant uppercase tracking-widest">
            Water:{" "}
            {card.conditions
              .map((c) => c.charAt(0).toUpperCase() + c.slice(1))
              .join(" & ")}
          </div>

          {card.bestSeasonLabel && (
            <div className="text-[11px] text-on-surface-variant">
              <span className="text-on-surface-variant/80">Best: </span>
              <span className="font-medium text-on-surface">
                {card.bestSeasonLabel}
              </span>
            </div>
          )}

          <div className="flex items-center justify-between pt-2 mt-0.5 border-t border-outline-variant/20">
            <div className="flex items-baseline gap-1">
              <span className="text-lg font-bold font-headline">
                {Math.round(card.avgWindSpeedKts)}
              </span>
              <span className="text-[11px] text-on-surface-variant">kts</span>
            </div>
            <span className="text-[9px] text-on-surface-variant uppercase font-bold tracking-tighter">
              Next 7 days
            </span>
          </div>
        </div>
      </Link>

      <div className="px-4 pb-3 pt-0">
        <a
          href={flightUrl}
          target="_blank"
          rel="nofollow noopener noreferrer"
          onClick={(e) => e.stopPropagation()}
          className="flex items-center justify-center gap-1.5 w-full rounded-full border border-primary/40 bg-primary/10 px-3 py-2 text-[11px] font-bold uppercase tracking-wide text-primary hover:bg-primary/20 transition-colors"
        >
          <span className="material-symbols-outlined text-[16px]">flight</span>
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
  const { origin } = useOriginAirport();
  const [cards, setCards] = useState<TrendingLiveCard[] | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    const cached = readClientCache(sportMode);
    // Hydrate from session cache on sport toggle, or show loading when cold.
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
      const scrollAmount = 256;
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
        className="flex items-start overflow-x-auto gap-4 px-6 md:px-12 no-scrollbar pb-4 min-h-[280px]"
      >
        {holdForData ? (
          <div className="w-full min-h-[280px] flex items-center justify-center px-6">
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
