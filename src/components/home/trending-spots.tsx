"use client";

import { useMemo, useRef } from "react";
import { useMinDuration } from "@/hooks/useMinDuration";
import { TRENDING_COUNT } from "@/lib/trending-window";
import Link from "next/link";
import Image from "next/image";
import { RankedSpot, FlightPrice } from "@/types";
import { degreesToCardinal } from "@/lib/utils";
import { getSpotImage } from "@/lib/spot-images";
import { calculateWindValueScore, kiteableHoursPct } from "@/lib/scoring";
import { StarRating } from "@/components/ui/star-rating";
import { FlightPriceChip } from "@/components/ui/flight-price-chip";
import { useDealPrices } from "@/hooks/useDealPrices";
import type { RoutePrice } from "@/lib/pricing";
import { directionVerdict } from "@/lib/direction";
import { SPOT_DIRECTIONS } from "@/lib/spot-directions";
import { ProgressBar } from "@/components/ui/progress-bar";
import { buildSkyscannerUrl, buildSkyscannerSearchUrl } from "@/lib/affiliate-links";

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

// Onshore/offshore depends on which way the BEACH FACES, not on absolute
// compass direction. SPOT_DIRECTIONS holds the shoreNormalDeg + usable arc
// per spot — feeding both into directionVerdict gives the correct shore-
// relative label. Falls back to the cardinal bearing when a spot has no
// direction data (avoids misleading users with a guess).
function getWindDirectionLabel(spotId: string, deg: number): string {
  const dir = SPOT_DIRECTIONS[spotId];
  if (!dir) return degreesToCardinal(deg);
  const verdict = directionVerdict(
    { usableDirections: dir.usableDirections, shoreNormalDeg: dir.shoreNormalDeg },
    deg,
  );
  switch (verdict) {
    case "onshore": return "On-Shore";
    case "side": return "Side-On";
    case "offshore": return "Off-Shore";
    case "unknown": return degreesToCardinal(deg);
  }
}

// Small compass with a rotating arrow + a shore reference arc.
//
// Convention: arrow points in the direction the wind FLOWS TO (downstream),
// not where it comes from. Why: when the label reads "On-Shore", users
// expect the arrow to visually point AT the land, not out to sea. Wind FROM
// 90° (E) blows toward 270° (W) → arrow points left/west. That matches the
// kiter's mental model — "this is the way the wind pushes you."
//
// shoreNormalDeg in our data points from the spot toward the open water, so
// the land sits at the opposite bearing. Drawing a small filled arc on the
// LAND side makes onshore/offshore self-evident: arrow points into the arc
// → onshore; arrow points away from the arc → offshore.
function WindCompass({
  deg,
  shoreNormalDeg,
  size = 36,
}: {
  deg: number;
  shoreNormalDeg?: number;
  size?: number;
}) {
  const flowDeg = (deg + 180) % 360;
  const landDeg =
    typeof shoreNormalDeg === "number" ? (shoreNormalDeg + 180) % 360 : null;

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 40 40"
      className="text-primary"
      aria-hidden
    >
      <circle cx="20" cy="20" r="17" stroke="currentColor" strokeWidth="1.2" fill="none" opacity="0.4" />
      {/* Shore reference: short arc segment on the LAND side of the compass.
          Rendered as a thicker, dimmer stroke so it reads as "this side is
          land" without competing with the wind arrow. Drawn at angle 0 (top)
          then rotated to landDeg so the geometry is reusable. */}
      {landDeg !== null && (
        <g transform={`rotate(${landDeg} 20 20)`}>
          {/* Arc spans ~55° centered on the land bearing, sitting just outside
              the inner circle. End-points computed from polar coords with the
              top of the SVG = angle 0; arc sweep is counter-clockwise. */}
          <path
            d="M 12.5 4.5 A 17 17 0 0 1 27.5 4.5"
            stroke="currentColor"
            strokeWidth="2.5"
            fill="none"
            opacity="0.55"
            strokeLinecap="round"
          />
        </g>
      )}
      {/* Cardinal tick marks. N is slightly emphasized for orientation. */}
      <line x1="20" y1="3" x2="20" y2="7" stroke="currentColor" strokeWidth="1.5" opacity="0.7" />
      <line x1="37" y1="20" x2="33" y2="20" stroke="currentColor" strokeWidth="1" opacity="0.4" />
      <line x1="20" y1="37" x2="20" y2="33" stroke="currentColor" strokeWidth="1" opacity="0.4" />
      <line x1="3" y1="20" x2="7" y2="20" stroke="currentColor" strokeWidth="1" opacity="0.4" />
      {/* Notched-arrow shape with centroid at (20, 20) so rotation pivots
          cleanly. Rotated by flowDeg (= deg + 180) → arrow shows where the
          wind is GOING. */}
      <g transform={`rotate(${flowDeg} 20 20)`}>
        <path d="M 20 11 L 25 27 L 20 22 L 15 27 Z" fill="currentColor" />
      </g>
    </svg>
  );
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
  // Blended wind×price Wind Value stars, computed by the parent (so the row
  // sort and the badge agree). Wind-only when no price is available.
  score: number;
  // undefined = price still loading; RoutePrice = resolved (may be
  // priceUnavailable, in which case the card shows the Skyscanner CTA).
  price?: RoutePrice;
  // Fixed trip window, forwarded to the spot page link so it prices the same
  // dates the card showed (the card-link previously dropped these).
  depart?: string | null;
  returnDate?: string | null;
  // Gates the deal-engine pricing path. true = origin resolved, real prices
  // stream in (loading chip → price). false = no origin → no API calls; the card
  // shows the origin-less Skyscanner CTA instead.
  pricingEnabled: boolean;
  // Skyscanner fallback URL for this card. Route-specific when an origin is
  // known (origin→dest), origin-less "flights to {dest}" otherwise. Shown
  // whenever there's no real Duffel price (no inventory, or no origin) so every
  // card always offers a working price path.
  skyscannerHref: string;
  // Other spots in the same destination cluster (e.g. Boca Grandi alongside
  // Fisherman's Hut for Aruba). Listed on the card so one card covers the
  // whole place instead of one card per spot.
  siblings: string[];
}

export function TrendingCard({ ranked, index, score, price, depart, returnDate, pricingEnabled, skyscannerHref, siblings }: TrendingCardProps) {
  const skillLabel = getSkillLabel(ranked);

  // Forward the trip window so the spot page can price the same dates. Without
  // this the spot page had no depart param and showed no from-origin price.
  const spotHref = depart
    ? `/spots/${ranked.spot.id}?depart=${depart}${returnDate ? `&return=${returnDate}` : ""}`
    : `/spots/${ranked.spot.id}`;

  // Average gust across the same forecast window as avgWindSpeedKts. We show
  // the avg, not the peak, so the number stays comparable to the sustained-
  // wind figure — a peak-gust across 14 days would dwarf a sensible avg and
  // mislead. Click into the spot detail page for current/peak gust by hour.
  const avgGustKts = useMemo(() => {
    if (ranked.avgGustSpeedKts != null) return ranked.avgGustSpeedKts;
    if (!ranked.forecast?.length) return 0;
    const sum = ranked.forecast.reduce((s, h) => s + h.gustSpeedKts, 0);
    return sum / ranked.forecast.length;
  }, [ranked.avgGustSpeedKts, ranked.forecast]);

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
            <StarRating
              score={score}
              size="xs"
              showNumeric
            />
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

        {/* Two states only. With an origin, a card only reaches render once it
            has a REAL flight price (TrendingSpots filters out unpriced/estimate-
            only cards and holds the whole row behind a loader until prices
            settle) → price chip, plus a "usually {baseline}" note when it's a
            deal. With no origin (and no geo fallback) there's nothing to price →
            Skyscanner CTA so the card is never a dead end. The CTA is a button,
            not an <a>, because the whole card is already a <Link>. */}
        <div className="mb-3 flex items-center gap-2 flex-wrap">
          {pricingEnabled && price?.currentValue != null ? (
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
            <button
              type="button"
              onClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
                window.open(skyscannerHref, "_blank", "noopener,noreferrer");
              }}
              className="inline-flex items-center rounded-full bg-surface-container px-2.5 py-0.5 text-xs hover:bg-surface-container-high transition-colors cursor-pointer"
            >
              <span className="text-primary font-medium">Find flights on Skyscanner →</span>
            </button>
          )}
        </div>

        <div className="flex items-center justify-between pt-4 border-t border-outline-variant/20">
          <div className="flex items-baseline gap-1">
            <span className="text-xl font-bold font-headline">
              {Math.round(ranked.avgWindSpeedKts)}
            </span>
            <span className="text-xs text-on-surface-variant">→</span>
            <span className="text-xl font-bold font-headline">
              {Math.round(avgGustKts)}
            </span>
            <span className="text-xs text-on-surface-variant">kts</span>
          </div>
          <div className="flex items-center gap-2">
            <span className="text-[10px] text-on-surface-variant uppercase font-bold tracking-tighter">
              {getWindDirectionLabel(ranked.spot.id, ranked.dominantDirection)}
            </span>
            <WindCompass
              deg={ranked.dominantDirection}
              shoreNormalDeg={SPOT_DIRECTIONS[ranked.spot.id]?.shoreNormalDeg}
            />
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
  geoOrigin,
  depart,
  returnDate,
}: TrendingSpotsProps) {
  const scrollContainerRef = useRef<HTMLDivElement>(null);

  // Explicit origin wins; otherwise fall back to the geolocation guess so
  // first-time visitors still get prices. pricingEnabled gates ALL flight
  // work — no origin → no routes → zero API calls.
  const priceOrigin = origin || geoOrigin || null;
  const originIsGuess = !origin && !!geoOrigin;
  const pricingEnabled = !!priceOrigin && !!depart;

  // Score the FIXED set (the top-10 snapshot clusters, already ≥3.5★ at build
  // time) for the star badge + sort — no wind-threshold filter, no backfill.
  // The row shows exactly these, ordered by current wind value. Clustering is
  // defensive: the set is already one-per-destination, so siblings are normally
  // empty. Capped at TRENDING_COUNT.
  const clustered = useMemo(() => {
    const scored = spots
      .map((r) => ({
        ranked: r,
        score: calculateWindValueScore({
          avgWindKts: r.avgWindSpeedKts,
          rideableHoursPct: r.rideableHoursPct ?? kiteableHoursPct(r.forecast, 12),
          kiteableDaysPct: r.kiteableDaysPct,
        }).stars,
      }))
      .sort((a, b) => b.score - a.score);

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
    return out.slice(0, TRENDING_COUNT);
  }, [spots]);

  // Price ALL cards up front (≤10) via the deal engine (cache → Travelpayouts →
  // Duffel). These are the exact routes the nightly warm cron pre-prices for
  // the pinned window (trending-window.ts), so the batch is a single fast cache
  // read on the common path. dests deduped by nearestAirport; a card whose
  // airport IS the origin is excluded (you can't fly to your own city — it
  // never prices, so it drops out below). No origin → no calls.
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

  // Merge prices, then DROP any card without a real live price. Estimate-only
  // (currentValue null, baseline set) and unavailable routes are excluded — the
  // row shows only cards with a bookable number. When pricing is disabled (no
  // origin AND no geo) we keep all cards for the origin-less Skyscanner CTA.
  const ranked = useMemo(() => {
    const withPrice = clustered.map((e) => ({
      ...e,
      price: pricingEnabled
        ? prices.get(e.ranked.spot.nearestAirport.toUpperCase())
        : undefined,
    }));
    if (!pricingEnabled) return withPrice;
    return withPrice.filter((e) => e.price?.currentValue != null);
  }, [clustered, prices, pricingEnabled]);

  // Reveal-gate: hold the WHOLE row behind ONE loader until (a) live wind is in
  // on a true cold start, and (b) the price batch has SETTLED for the current
  // origin/dates — then reveal at once, no per-card pop-in, no stale-origin
  // flash. `settled` (not a loading flag) is the signal: it's false on the
  // first render and across an origin change until the new batch resolves, and
  // the hook's deadline guarantees it eventually flips true so the row can't
  // hang if a cold route stalls. With the snapshot seed, wind is already in, so
  // this is really "wait for the warm-cache price batch" — one fast read on the
  // common path.
  const holdForWind = useMinDuration(loading, 400) && clustered.length === 0;
  const holdForPrices = pricingEnabled && dests.length > 0 && !pricesSettled;
  const holdForData = holdForWind || holdForPrices;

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
            {priceOrigin
              ? `The windiest spots worldwide right now · flights from ${priceOrigin}${originIsGuess ? " (auto)" : ""}`
              : "The windiest spots worldwide right now · Add your airport to get prices"}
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
          // One loader for the whole row until prices settle. The row then
          // appears once, fully priced — no per-card pop-in. min-h-[340px]
          // holds the height so the page below doesn't jump on reveal.
          <div className="w-full min-h-[340px] flex items-center justify-center px-6">
            <ProgressBar
              value={0.6}
              label={holdForPrices ? "Finding live prices…" : "Finding live wind…"}
            />
          </div>
        ) : clustered.length === 0 ? (
          <div className="text-sm text-on-surface-variant px-2">
            No trending spots right now. Check back in a few hours.
          </div>
        ) : ranked.length === 0 ? (
          <div className="text-sm text-on-surface-variant px-2">
            No live flight prices for these spots right now. Check back soon.
          </div>
        ) : (
          ranked.map(({ ranked: r, price, score, siblings }, i) => (
            <TrendingCard
              key={r.spot.destinationId ?? r.spot.id}
              ranked={r}
              index={i}
              score={score}
              price={price}
              depart={depart}
              returnDate={returnDate}
              pricingEnabled={pricingEnabled}
              skyscannerHref={
                priceOrigin && depart
                  ? buildSkyscannerUrl(priceOrigin, r.spot.nearestAirport, depart, returnDate)
                  : buildSkyscannerSearchUrl(r.spot.nearestAirport)
              }
              siblings={siblings}
            />
          ))
        )}
      </div>
    </section>
  );
}
