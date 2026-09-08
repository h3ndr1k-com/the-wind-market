"use client";

import { useMemo, useRef } from "react";
import { useMinDuration } from "@/hooks/useMinDuration";
import {
  TRENDING_COUNT,
  passesTrendingWindFloor,
} from "@/lib/trending-window";
import Link from "next/link";
import Image from "next/image";
import { RankedSpot, FlightPrice } from "@/types";
import { getSpotImage } from "@/lib/spot-images";
import { calculateWindValueScore } from "@/lib/scoring";
import { StarRating } from "@/components/ui/star-rating";
import { FlightPriceChip } from "@/components/ui/flight-price-chip";
import { useDealPrices } from "@/hooks/useDealPrices";
import type { RoutePrice } from "@/lib/pricing";
import { ProgressBar } from "@/components/ui/progress-bar";
import { useSportMode } from "@/components/providers/sport-mode-provider";
import { useWindSummaries } from "@/hooks/useWindData";

interface TrendingSpotsProps {
  spots: RankedSpot[];
  loading: boolean;
  origin?: string;
  // Nearest-airport guess from geolocation, used to price flights when the
  // user hasn't explicitly set an origin. null when location is unavailable.
  geoOrigin?: string | null;
  depart?: string | null;
  returnDate?: string | null;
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

// Adapt the deal-engine RoutePrice to the FlightPrice shape FlightPriceChip
// renders. Only the display fields matter here (amount + currency); the chip
// ignores the booking-only fields.
function chipPrice(rp: RoutePrice): FlightPrice {
  return {
    amount: String(rp.currentValue ?? 0),
    currency: rp.currency,
    isRoundTrip: true,
    deepLinkUrl: rp.deepLink ?? "",
    flightOfferId: "",
    lastTicketingDate: null,
  };
}

interface TrendingCardProps {
  ranked: RankedSpot;
  index: number;
  // Live 14-day forecast when available. Snapshot climatology is not shown as
  // "current" kts — that produced a carousel of identical 4.4★ / 18 kts that
  // contradicted the same spots' own pages (0 kts / no days ≥ 15).
  displayKts: number | null;
  windCaption: string;
  score: number | null;
  // Resolved price with a real currentValue → price chip renders. Anything
  // else (undefined, estimate-only, unavailable) → NO price line at all. The
  // row-level filter normally only passes priced cards; unpriced cards reach
  // here only in the no-origin / nothing-priced fallback.
  price?: RoutePrice;
  // Fixed trip window, forwarded to the spot page link so it prices the same
  // dates the card showed (the card-link previously dropped these).
  depart?: string | null;
  returnDate?: string | null;
  // Other spots in the same destination cluster (e.g. Boca Grandi alongside
  // Fisherman's Hut for Aruba). Listed on the card so one card covers the
  // whole place instead of one card per spot.
  siblings: string[];
}

export function TrendingCard({ ranked, index, score, displayKts, windCaption, price, depart, returnDate, siblings }: TrendingCardProps) {
  const skillLabel = getSkillLabel(ranked);

  // Forward the trip window so the spot page can price the same dates. Without
  // this the spot page had no depart param and showed no from-origin price.
  const spotHref = depart
    ? `/spots/${ranked.spot.id}?depart=${depart}${returnDate ? `&return=${returnDate}` : ""}`
    : `/spots/${ranked.spot.id}`;

  return (
    <Link
      href={spotHref}
      prefetch={false}
      className="spotlight-hover w-[280px] md:w-[320px] shrink-0 h-[440px] glass-card rounded-2xl overflow-hidden group cursor-pointer hover:bg-surface-container-high/50 transition-all duration-300 flex flex-col"
    >
      <div className="relative h-40 w-full bg-surface-container-low">
        <Image
          src={getSpotImage(ranked.spot.id)}
          alt={`${ranked.spot.name}, ${ranked.spot.country}`}
          fill
          sizes="(max-width: 768px) 280px, 320px"
          // First card is the home page LCP candidate on mobile — preload it.
          // Subsequent cards are below-fold and stay lazy.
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
          <h4 className="text-2xl font-headline font-bold tracking-tight line-clamp-2 min-h-[4rem]">
            {ranked.spot.name}
          </h4>
          <div className="text-[11px] text-primary font-medium mt-1 min-h-[16px]">
            {siblings.length > 0
              ? `+ ${siblings.length === 1 ? siblings[0] : `${siblings.length} more spots`}`
              : ""}
          </div>
          <div className="text-[10px] text-on-surface-variant uppercase tracking-widest mt-1">
            Water:{" "}
            {ranked.spot.conditions
              .map((c) => c.charAt(0).toUpperCase() + c.slice(1))
              .join(" & ")}
          </div>
        </div>

        {/* Price line: real resolved price (plus a "usually {baseline}" note
            when it's a deal), or the modeled "≈ $X est." fallback when every
            provider missed. Nothing at all only when even the estimate is
            unresolvable — the min-height keeps card layouts aligned. */}
        <div className="mb-3 flex items-center gap-2 flex-wrap min-h-[20px]">
          {price?.currentValue != null ? (
            <>
              <FlightPriceChip
                status="price"
                price={chipPrice(price)}
                size="sm"
                noLink
              />
              {price.isDeal && price.baselineValue != null && (
                <span className="text-[10px] text-on-surface-variant">
                  usually{" "}
                  <span className="line-through">
                    {price.currency} {Math.round(price.baselineValue)}
                  </span>
                </span>
              )}
            </>
          ) : (
            price?.estimateUsd != null && (
              <FlightPriceChip
                status="unavailable"
                estimateUsd={price.estimateUsd}
                size="sm"
                noLink
              />
            )
          )}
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

export function TrendingSpots({
  spots,
  loading,
  origin,
  geoOrigin,
  depart,
  returnDate,
}: TrendingSpotsProps) {
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const { sportMode } = useSportMode();
  const spotIds = useMemo(() => spots.map((s) => s.spot.id), [spots]);
  const { summaries } = useWindSummaries(spotIds, sportMode);

  // Explicit origin wins; otherwise fall back to the geolocation guess so
  // first-time visitors still get prices. pricingEnabled gates ALL flight
  // work — no origin → no routes → zero API calls.
  const priceOrigin = origin || geoOrigin || null;
  const originIsGuess = !origin && !!geoOrigin;
  const pricingEnabled = !!priceOrigin && !!depart;

  // Score the FIXED pool for the star badge + sort. Prefer the live 14-day
  // summary (same source as the spot page). Until that lands, do not paint
  // snapshot climatology as current wind — those numbers were dummy-looking
  // (identical 4.4★ / 18 kts) and contradicted the spot pages. Once live
  // stars arrive, drop anything below MIN_TRENDING_STARS (4.5) — calm cards
  // must not appear just because they were in-season at snapshot time.
  const clustered = useMemo(() => {
    const scored = spots
      .map((r) => {
        const live = summaries?.get(r.spot.id);
        const score = live
          ? calculateWindValueScore({
              avgWindKts: live.avgWindSpeedKts,
              rideableHoursPct: live.rideableHoursPct,
              kiteableDaysPct: live.kiteableDaysPct,
            }).stars
          : null;
        return {
          ranked: r,
          score,
          displayKts: live ? live.avgWindSpeedKts : null,
          windCaption: live ? "Next 14 days" : "Wind loading",
        };
      })
      .filter((e) => passesTrendingWindFloor(e.score))
      .sort((a, b) => (b.score ?? -1) - (a.score ?? -1));

    const byDest = new Map<string, number>();
    const out: Array<(typeof scored)[number] & { siblings: string[] }> = [];
    for (const e of scored) {
      const key = e.ranked.spot.destinationId ?? e.ranked.spot.id;
      const at = byDest.get(key);
      if (at === undefined) {
        byDest.set(key, out.length);
        out.push({ ...e, siblings: [] });
      } else {
        out[at].siblings.push(e.ranked.spot.name);
      }
    }
    return out;
  }, [spots, summaries]);

  // Price the WHOLE pool (≤40) via the deal engine (cache → Travelpayouts →
  // Duffel). These are the exact routes the nightly warm cron pre-prices for
  // the pinned window (trending-window.ts), so the batch is a single fast cache
  // read on the common path. dests deduped by nearestAirport; the visitor's own
  // airport is excluded (you can't fly to your own city). No origin → no calls.
  const dests = useMemo(
    () =>
      pricingEnabled
        ? [
            ...new Set(
              clustered
                .map((e) => e.ranked.spot.nearestAirport.toUpperCase())
                .filter((iata) => iata !== priceOrigin?.toUpperCase()),
            ),
          ]
        : [],
    [clustered, pricingEnabled, priceOrigin],
  );
  const { prices, settled: pricesSettled } = useDealPrices({
    origin: pricingEnabled ? priceOrigin : null,
    dests,
    depart: depart ?? null,
    returnDate,
    cacheDays: 7,
  });

  // The displayed row: the top TRENDING_COUNT pool spots WITH a real resolved
  // price, wind-ordered — pool headroom backfills past spots that aren't
  // bookable from this origin, so the row stays full wherever coverage allows.
  // Until prices resolve (and when there's no origin, or nothing priced at
  // all) fall back to the top-10 by wind with NO price line — never a "check
  // Skyscanner" filler on a card. Prices attach only once the CURRENT
  // signature settled, so an origin switch can't flash the old origin's
  // numbers; late post-deadline resolutions still stream in because `prices`
  // keeps updating after `settled`.
  const ranked = useMemo(() => {
    const ready = pricingEnabled && pricesSettled;
    const withPrice = clustered.map((e) => ({
      ...e,
      price: ready
        ? prices.get(e.ranked.spot.nearestAirport.toUpperCase())
        : undefined,
    }));
    // A modeled estimate counts as "priced" for row membership — a card with
    // "≈ $X est." beats dropping the destination from the row entirely.
    const priced = withPrice.filter(
      (e) => e.price?.currentValue != null || e.price?.estimateUsd != null,
    );
    const shown = priced.length > 0 ? priced : withPrice.map((e) => ({ ...e, price: undefined }));
    return shown.slice(0, TRENDING_COUNT);
  }, [clustered, prices, pricingEnabled, pricesSettled]);

  // Loader only for the TRUE cold start with nothing to render (no snapshot
  // seed at all). Prices never block the row.
  const holdForData = useMinDuration(loading, 400) && clustered.length === 0;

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
            Peak Season Wind
          </h2>
          <h3 className="text-3xl font-headline font-bold">Trending Spots</h3>
          <p className="text-sm text-on-surface-variant mt-1">
            {priceOrigin
              ? `The windiest spots this time of year · flights from ${priceOrigin}${originIsGuess ? " (auto)" : ""}`
              : "The windiest spots this time of year · Add your airport to get prices"}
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
          // True cold start only (no snapshot seed) — never shown for prices.
          <div className="w-full min-h-[340px] flex items-center justify-center px-6">
            <ProgressBar value={0.6} label="Loading trending spots…" />
          </div>
        ) : ranked.length === 0 ? (
          <div className="text-sm text-on-surface-variant px-2">
            Trending spots are being refreshed. Check back shortly.
          </div>
        ) : (
          ranked.map(({ ranked: r, price, score, displayKts, windCaption, siblings }, i) => (
            <TrendingCard
              key={r.spot.destinationId ?? r.spot.id}
              ranked={r}
              index={i}
              score={score}
              displayKts={displayKts}
              windCaption={windCaption}
              price={price}
              depart={depart}
              returnDate={returnDate}
              siblings={siblings}
            />
          ))
        )}
      </div>
    </section>
  );
}
