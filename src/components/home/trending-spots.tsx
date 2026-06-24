"use client";

import { useMemo, useRef, useState, useEffect } from "react";
import Link from "next/link";
import Image from "next/image";
import { RankedSpot, FlightPrice } from "@/types";
import { degreesToCardinal } from "@/lib/utils";
import { getSpotImage } from "@/lib/spot-images";
import { buildSkyscannerUrl } from "@/lib/affiliate-links";
import { calculateWindValueScore, kiteableHoursPct } from "@/lib/scoring";
import { StarRating } from "@/components/ui/star-rating";
import { FlightPriceChip } from "@/components/ui/flight-price-chip";
import { useFlightPricesBatch, routeKey, type PriceRoute } from "@/hooks/useFlightPricesBatch";
import { directionVerdict } from "@/lib/direction";
import { SPOT_DIRECTIONS } from "@/lib/spot-directions";
import { ProgressBar } from "@/components/ui/progress-bar";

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

// Only spots at or above this sustained wind threshold are eligible for the
// trending row — matches how most kite surfers think about "worth traveling
// for." Adjust in lockstep with SPORT_CONFIG thresholds if that file changes.
const MIN_TRENDING_WIND_KTS = 15;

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

interface TrendingCardProps {
  ranked: RankedSpot;
  index: number;
  // Blended wind×price Wind Value stars, computed by the parent (so the row
  // sort and the badge agree). Wind-only when no price is available.
  score: number;
  // undefined = price still loading; null = no flight found; FlightPrice = found.
  price?: FlightPrice | null;
  // Skyscanner search URL, set by the parent only when there's no bookable
  // Duffel price — drives the fallback CTA. null when a price exists.
  flightSearchUrl?: string | null;
  // When false (no origin resolved), the card hides the price chip entirely.
  pricingEnabled: boolean;
  // Other spots in the same destination cluster (e.g. Boca Grandi alongside
  // Fisherman's Hut for Aruba). Listed on the card so one card covers the
  // whole place instead of one card per spot.
  siblings: string[];
}

function TrendingCard({ ranked, index, score, price, flightSearchUrl, pricingEnabled, siblings }: TrendingCardProps) {
  const skillLabel = getSkillLabel(ranked);

  // Average gust across the same forecast window as avgWindSpeedKts. We show
  // the avg, not the peak, so the number stays comparable to the sustained-
  // wind figure — a peak-gust across 14 days would dwarf a sensible avg and
  // mislead. Click into the spot detail page for current/peak gust by hour.
  const avgGustKts = useMemo(() => {
    if (!ranked.forecast?.length) return 0;
    const sum = ranked.forecast.reduce((s, h) => s + h.gustSpeedKts, 0);
    return sum / ranked.forecast.length;
  }, [ranked.forecast]);

  return (
    <Link
      href={`/spots/${ranked.spot.id}`}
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

        {pricingEnabled && (
          <div className="mb-3">
            {price === undefined ? (
              <FlightPriceChip status="loading" size="sm" />
            ) : price ? (
              <FlightPriceChip status="price" price={price} size="sm" noLink />
            ) : flightSearchUrl ? (
              // No bookable Duffel price → Skyscanner search. A <button> (not an
              // <a>) because the whole card is already a <Link> to the spot page
              // and nested anchors are invalid; stopPropagation stops the card
              // navigation from also firing on click.
              <button
                type="button"
                onClick={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  window.open(flightSearchUrl, "_blank", "noopener,noreferrer");
                }}
                className="inline-flex items-center gap-1 rounded-full bg-surface-container px-2.5 py-0.5 text-xs font-medium text-primary hover:bg-surface-container-high transition-colors"
              >
                <span className="material-symbols-outlined text-[14px]">flight_takeoff</span>
                Check Skyscanner →
              </button>
            ) : (
              <FlightPriceChip status="unavailable" size="sm" noLink />
            )}
          </div>
        )}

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

  // Candidate set: 15+ kt with a non-zero wind-quality score. Price-independent
  // so the set stays stable while prices stream in — only the order + stars
  // below react to price.
  const eligible = useMemo(() => {
    return spots
      .filter((r) => r.avgWindSpeedKts >= MIN_TRENDING_WIND_KTS)
      // Wind-speed alone isn't enough — a spot can hit 15+ kts but still score
      // 0★ from bad direction or low kiteable hours. Trending = good for a
      // trip, so drop zero-star results entirely.
      .filter(
        (r) =>
          calculateWindValueScore({
            avgWindKts: r.avgWindSpeedKts,
            rideableHoursPct: kiteableHoursPct(r.forecast, 12),
            kiteableDaysPct: r.kiteableDaysPct,
          }).stars > 0,
      );
  }, [spots]);

  // Batch-price the candidate set: one L2 read → concurrency-capped fallback →
  // 10-min SPA cache → background warm. This is the cost-safe path the old
  // per-card useFlightPrice lacked (it fired ~20 parallel requests per land).
  const routes = useMemo<PriceRoute[]>(() => {
    if (!pricingEnabled) return [];
    return eligible.map((r) => ({
      origin: priceOrigin!,
      destination: r.spot.nearestAirport,
      depart: depart!,
      returnDate: returnDate ?? undefined,
    }));
  }, [eligible, pricingEnabled, priceOrigin, depart, returnDate]);

  const { prices, loading: pricesLoading } = useFlightPricesBatch(routes);

  // Final ordering: fold the flight cost into the SAME wind-value formula used
  // across the app — windy + cheap = 5★, less windy + cheap = 4★ — and sort by
  // it. Re-orders as prices arrive (two-phase, like the wind data itself).
  const ranked = useMemo(() => {
    const scored = eligible
      .map((r) => {
        const price = pricingEnabled
          ? prices.get(
              routeKey({
                origin: priceOrigin!,
                destination: r.spot.nearestAirport,
                depart: depart!,
                returnDate: returnDate ?? undefined,
              }),
            )
          : undefined;
        const score = calculateWindValueScore({
          avgWindKts: r.avgWindSpeedKts,
          rideableHoursPct: kiteableHoursPct(r.forecast, 12),
          kiteableDaysPct: r.kiteableDaysPct,
          estimatedFlightCost: price ? parseFloat(price.amount) : undefined,
        }).stars;
        // null price = Duffel has no bookable offer → offer a Skyscanner search.
        const flightSearchUrl =
          pricingEnabled && price === null
            ? buildSkyscannerUrl(
                priceOrigin!,
                r.spot.nearestAirport,
                depart!,
                returnDate,
              )
            : null;
        return { ranked: r, price, score, flightSearchUrl };
      })
      // Spots with a real flight price lead; no-price spots trail. Their score
      // is wind-only (no cost to blend in), so ranking them against priced
      // spots is apples-to-oranges — otherwise a windy-but-unbookable spot
      // (e.g. St. François) shows an inflated 5★ at the front of the row.
      .sort((a, b) => {
        const aPriced = a.price ? 1 : 0;
        const bPriced = b.price ? 1 : 0;
        if (aPriced !== bPriced) return bPriced - aPriced;
        return b.score - a.score;
      });

    // Collapse to one card per destination cluster (destinationId — the same
    // grouping /deals uses, e.g. Aruba's Fisherman's Hut + Boca Grandi). The
    // best-scoring spot is the headline; the rest of the cluster ride along as
    // `siblings` so the row shows one Aruba card listing both spots instead of
    // two near-identical cards (same country, same flight). Falls back to
    // spot.id when a spot has no cluster, so unclustered spots stay distinct.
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
  }, [eligible, prices, pricingEnabled, priceOrigin, depart, returnDate]);

  // Hard ceiling: if wind + prices haven't both settled within 15 s of the
  // trip context changing, reveal anyway. Prevents the section freezing when
  // Open-Meteo or the Duffel batch endpoint is slow or unresponsive.
  const tripSig = `${priceOrigin ?? ""}|${depart ?? ""}|${returnDate ?? ""}`;
  const [forceReveal, setForceReveal] = useState(false);
  useEffect(() => {
    setForceReveal(false);
    const t = setTimeout(() => setForceReveal(true), 15_000);
    return () => clearTimeout(t);
  }, [tripSig]);

  const holdForData =
    !forceReveal && (loading || (pricingEnabled && pricesLoading));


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
              ? `15+ kt wind right now · flights from ${priceOrigin}${originIsGuess ? " (auto)" : ""}`
              : "15+ kt wind right now · set your airport for flight prices"}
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
        className="flex items-start overflow-x-auto gap-6 px-6 md:px-12 no-scrollbar pb-4 min-h-[340px]"
      >
        {holdForData ? (
          // Live loader while wind + prices resolve. The row then appears once,
          // already sorted by value — no reshuffle. The wrapper spans the full
          // width and holds min-h-[340px] so the loader centers and the page
          // below doesn't jump when cards swap in.
          <div className="w-full min-h-[340px] flex items-center justify-center px-6">
            <ProgressBar
              windLoading={loading}
              value={(() => {
                // Wind done: first 50%. Prices: each resolved route = one tick.
                // When pricing disabled, wind landing = 100%.
                const windPart = pricingEnabled ? 0.5 : 1;
                const pricePart = pricingEnabled
                  ? (prices.size / Math.max(1, routes.length)) * 0.5
                  : 0;
                return windPart + pricePart;
              })()}
              label={loading ? "Finding live wind…" : "Finding flight prices…"}
            />
          </div>
        ) : ranked.length === 0 ? (
          <div className="text-sm text-on-surface-variant px-2">
            No spots at 15+ kts right now. Check back in a few hours.
          </div>
        ) : (
          ranked.map(({ ranked: r, price, score, flightSearchUrl, siblings }, i) => (
            <TrendingCard
              key={r.spot.destinationId ?? r.spot.id}
              ranked={r}
              index={i}
              score={score}
              price={price}
              flightSearchUrl={flightSearchUrl}
              pricingEnabled={pricingEnabled}
              siblings={siblings}
            />
          ))
        )}
      </div>
    </section>
  );
}
