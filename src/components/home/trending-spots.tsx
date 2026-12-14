"use client";

import { useContext, useEffect, useRef, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import Image from "next/image";
import { getSpotImage } from "@/lib/spot-images";
import { StarRating } from "@/components/ui/star-rating";
import { HomeTripContext } from "@/contexts/home-trip";
import { buildTrendingFlightUrl } from "@/lib/affiliate-links";
import type { TrendingLiveCard } from "@/lib/trending-rank";
import {
  resolveTrendingDisplayCards,
  writeSessionTrendingCards,
} from "@/lib/trending-session-cache";
import {
  TRENDING_CARD_MIN_HEIGHT_CLASS,
  TRENDING_CARD_PHOTO_HEIGHT_CLASS,
  TRENDING_CARD_SCROLL_PX,
  TRENDING_CARD_SKELETON_CLASS,
  TRENDING_CARD_WIDTH_CLASS,
  TRENDING_ROW_MIN_HEIGHT_CLASS,
} from "@/components/home/trending-card-layout";
import { formatSkillRange, skillRangeTone } from "@/components/home/trending-skill-label";

const subscribeToHydration = () => () => {};
const emptyTrip = { origin: "", depart: undefined, returnDate: undefined };

interface TrendingCardProps {
  card: TrendingLiveCard;
  index: number;
}

export function TrendingCard({ card, index }: TrendingCardProps) {
  const skillLabel = formatSkillRange(card.skillLevels);
  // The search form can restore a trip before this streamed row hydrates.
  // Match the server href first so React applies the restored href after hydration.
  const trip = useContext(HomeTripContext);
  const hydrated = useSyncExternalStore(subscribeToHydration, () => true, () => false);
  const { origin, depart, returnDate } = hydrated ? trip : emptyTrip;
  const spotUrl = new URLSearchParams();
  if (origin) spotUrl.set("origin", origin);
  if (depart && returnDate) {
    spotUrl.set("depart", depart);
    spotUrl.set("return", returnDate);
  }
  const spotHref = `/spots/${card.spotId}${spotUrl.size ? "?" + spotUrl : ""}`;
  const flightUrl = buildTrendingFlightUrl({
    origin: origin || undefined,
    destination: card.nearestAirport,
    depart,
    returnDate,
  });
  const siblingLine =
    card.siblingNames.length > 0
      ? `+ ${card.siblingNames.length === 1 ? card.siblingNames[0] : `${card.siblingNames.length} more spots`}`
      : null;

  return (
    <div
      className={`trending-card spotlight-hover ${TRENDING_CARD_WIDTH_CLASS} ${TRENDING_CARD_MIN_HEIGHT_CLASS} glass-card rounded-2xl overflow-hidden group hover:bg-surface-container-high/50 transition-all duration-300 flex flex-col`}
      data-trending-card=""
      data-trending-kts={Math.round(card.avgWindSpeedKts)}
      data-trending-stars={card.windValueStars}
    >
      <Link
        href={spotHref}
        prefetch={false}
        className="flex flex-col min-w-0"
        aria-label={`Check spot: ${card.name}`}
      >
        <div
          className={`relative ${TRENDING_CARD_PHOTO_HEIGHT_CLASS} w-full shrink-0 bg-surface-container-low`}
        >
          <Image
            src={getSpotImage(card.spotId)}
            alt={`${card.name}, ${card.country}`}
            fill
            sizes="208px"
            priority={index === 0}
            className="object-cover"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-black/50 via-transparent to-black/10" />
          <div className="absolute top-1.5 right-1.5 left-1.5 flex justify-end min-w-0">
            <div
              className="px-1.5 py-1 rounded-full bg-surface-container/80 backdrop-blur-sm shrink-0"
              data-trending-stars-row=""
            >
              <StarRating score={card.windValueStars} size="fluid" showNumeric />
            </div>
          </div>
        </div>

        <div
          className="px-3 pt-2 pb-1.5 flex flex-col gap-0.5 text-left min-w-0"
          data-trending-body=""
        >
          {/* Long country names ("Saint Vincent and the Grenadines") wrap
              instead of pushing the row past the card edge. */}
          <div className="trending-meta flex-wrap gap-y-0">
            <span className="font-semibold text-on-surface-variant min-w-0 whitespace-normal">
              {card.country}
            </span>
            {skillLabel ? (
              <>
                <span className="w-1 h-1 bg-outline-variant rounded-full shrink-0" />
                <span
                  className={`uppercase font-bold shrink-0 ${skillRangeTone(card.skillLevels)}`}
                  data-trending-skill=""
                >
                  {skillLabel}
                </span>
              </>
            ) : null}
          </div>

          <h4 className="trending-title font-headline font-bold tracking-tight">
            {card.name}
          </h4>

          <div className="trending-meta text-on-surface-variant uppercase tracking-widest">
            Water:{" "}
            {card.conditions
              .map((c) => c.charAt(0).toUpperCase() + c.slice(1))
              .join(" & ")}
          </div>

          <div className="flex items-center pt-0.5">
            {card.avgWindSpeedKts > 0 ? (
              <div className="flex items-baseline gap-0.5">
                <span className="trending-kts font-bold font-headline">
                  {Math.round(card.avgWindSpeedKts)}
                </span>
                <span className="trending-meta text-on-surface-variant">kts</span>
              </div>
            ) : (
              <span className="trending-meta text-on-surface-variant">-</span>
            )}
          </div>

          {siblingLine ? (
            <div className="trending-meta text-primary font-medium">
              {siblingLine}
            </div>
          ) : null}
        </div>
      </Link>

      <div className="trending-card-actions mt-auto shrink-0">
        <Link
          href={spotHref}
          prefetch={false}
          data-trending-cta="spot"
          className="spot-cta trending-cta flex items-center justify-center gap-1 w-full rounded-full border border-outline-variant/40 bg-surface-container/40 px-2 font-bold uppercase tracking-wide text-on-surface hover:bg-surface-container-high transition-colors"
        >
          Check spot
        </Link>
        <a
          href={flightUrl}
          target="_blank"
          rel="nofollow noopener noreferrer"
          onClick={(e) => e.stopPropagation()}
          data-trending-cta="flights"
          className="spot-cta trending-cta flex items-center justify-center gap-1 w-full rounded-full border border-primary/40 bg-primary/10 px-2 font-bold uppercase tracking-wide text-primary hover:bg-primary/20 transition-colors"
        >
          <span className="material-symbols-outlined trending-cta-icon">flight</span>
          Check flights
        </a>
      </div>
    </div>
  );
}

export const SECTION_EYEBROW = "Worldwide Wind";
export const SECTION_TITLE = "Trending Spots";
export const SECTION_SUBTITLE = "Today's wind";
export const EMPTY_TRENDING = "No spots at 10 knots or more today.";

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

/** Placeholder boxes while today's live rank streams in. Never says empty. */
export function TrendingSpotsSkeleton() {
  return (
    <section className="mb-24" data-trending-source="today" data-trending-loading="">
      <TrendingSpotsHeader />
      <div
        className={`flex items-stretch overflow-x-auto gap-3 px-6 md:px-12 no-scrollbar pb-4 ${TRENDING_ROW_MIN_HEIGHT_CLASS}`}
      >
        {Array.from({ length: 6 }, (_, i) => (
          <div
            key={i}
            className={`${TRENDING_CARD_SKELETON_CLASS} rounded-2xl bg-surface-container-low animate-pulse`}
          />
        ))}
      </div>
    </section>
  );
}

/** Homepage Trending: snapshot spots + today's kts from the wind cache. */
export function TrendingSpots({ cards }: { cards: TrendingLiveCard[] }) {
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  // SSR may return [] on a cold instance; keep the last non-empty row from
  // this browser session so soft-nav / refresh does not blank the section.
  const [displayCards, setDisplayCards] = useState(cards);

  useEffect(() => {
    if (cards.length > 0) {
      writeSessionTrendingCards(cards);
      // eslint-disable-next-line react-hooks/set-state-in-effect -- client-only value (localStorage origin / sessionStorage cards) applied after mount so SSR HTML matches the first client paint.
      setDisplayCards(cards);
      return;
    }
    setDisplayCards(resolveTrendingDisplayCards(cards));
  }, [cards]);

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
    <section className="mb-24" data-trending-source="today">
      <TrendingSpotsHeader
        onScrollLeft={() => scroll("left")}
        onScrollRight={() => scroll("right")}
      />

      <div
        ref={scrollContainerRef}
        className={`flex items-stretch overflow-x-auto gap-3 px-6 md:px-12 no-scrollbar pb-4 ${TRENDING_ROW_MIN_HEIGHT_CLASS}`}
      >
        {displayCards.length === 0 ? (
          <div className="text-sm text-on-surface-variant px-2">
            {EMPTY_TRENDING}
          </div>
        ) : (
          displayCards.map((card, i) => (
            <TrendingCard
              key={card.destinationId}
              card={card}
              index={i}
            />
          ))
        )}
      </div>
    </section>
  );
}
