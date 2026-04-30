"use client";

import Link from "next/link";
import { useMemo } from "react";
import { FlightPrice, RankedSpot } from "@/types";
import {
  calculateWindValueScore,
  kiteableHoursPct,
} from "@/lib/scoring";
import { degreesToCardinal } from "@/lib/utils";
import { countryToFlag } from "@/lib/country-flag";
import { classifyDeal } from "@/lib/deal-tier";
import { useFlightPrice } from "@/hooks/useFlightPrice";
import { useFlightPriceAnalysis } from "@/hooks/useFlightPriceAnalysis";
import { StarRating } from "@/components/ui/star-rating";
import { FlightPriceChip } from "@/components/ui/flight-price-chip";

type SortMode = "windValue" | "windOnly" | "bestPrice";

interface SpotDealCardProps {
  ranked: RankedSpot;
  rank: number;
  tripDays: number;
  origin: string;
  depart: string | null;
  returnDate: string | null;
  sortMode?: SortMode;
  maxPriceUsd?: number | null;
  // Optional pre-computed riding-time %. Passed when the parent uses a
  // non-default rideable threshold (e.g. /deals filters). When omitted, the
  // card computes against the standard 12-kt floor.
  ridePctOverride?: number | null;
  // Optional injected price from a parent that batches fetches (e.g. /deals
  // sorting by best price). undefined = card fetches its own; null = parent
  // confirmed no price available; FlightPrice = use this and skip the hook.
  injectedPrice?: FlightPrice | null;
}

function formatDateRange(depart: string | null, returnDate: string | null): string | null {
  if (!depart) return null;
  const d = parseISO(depart);
  const r = returnDate ? parseISO(returnDate) : null;
  if (!d) return null;
  if (!r) return d.toLocaleDateString(undefined, { month: "short", day: "numeric" });
  return `${d.toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
  })} → ${r.toLocaleDateString(undefined, { month: "short", day: "numeric" })}`;
}

function parseISO(iso: string): Date | null {
  const d = new Date(iso + "T12:00:00");
  return Number.isNaN(d.getTime()) ? null : d;
}

function getSkillLabel(spot: RankedSpot["spot"]): string {
  if (spot.skillLevels.includes("advanced")) return "Expert";
  if (spot.skillLevels.includes("intermediate")) return "Intermediate";
  return "Beginner";
}

function getSkillColor(label: string): string {
  if (label === "Expert") return "text-tertiary";
  if (label === "Intermediate") return "text-primary-fixed-dim";
  return "text-primary";
}

export function SpotDealCard({
  ranked,
  rank,
  tripDays,
  origin,
  depart,
  returnDate,
  sortMode,
  maxPriceUsd = null,
  ridePctOverride,
  injectedPrice,
}: SpotDealCardProps) {
  const skill = getSkillLabel(ranked.spot);
  const windDir = degreesToCardinal(ranked.dominantDirection);
  const flag = countryToFlag(ranked.spot.country);

  // When the parent injects a price, short-circuit the hook by passing null
  // origin (the hook returns nulls immediately and skips the fetch).
  const hasInjected = injectedPrice !== undefined;
  const live = useFlightPrice({
    origin: hasInjected ? null : origin || null,
    destination: ranked.spot.nearestAirport,
    depart,
    returnDate,
  });
  const price = hasInjected ? injectedPrice : live.price;
  const loading = hasInjected ? false : live.loading;
  const unavailable = hasInjected ? injectedPrice === null : live.unavailable;

  const { quartiles } = useFlightPriceAnalysis({
    origin: origin || null,
    destination: ranked.spot.nearestAirport,
    departureDate: depart,
    currency: price?.currency,
  });

  const deal = price
    ? classifyDeal(parseFloat(price.amount), quartiles)
    : { tier: "normal" as const, discountPct: 0 };

  // Compute riding-time % internally so the card works even when the parent
  // doesn't pre-compute it (e.g. /explore). Parent override wins when set.
  const computedRidePct = useMemo(
    () => kiteableHoursPct(ranked.forecast, 12),
    [ranked.forecast]
  );
  const ridePct = ridePctOverride ?? computedRidePct;

  const windValueScore = calculateWindValueScore({
    avgWindKts: ranked.avgWindSpeedKts,
    rideableHoursPct: ridePct,
    estimatedFlightCost: price ? parseFloat(price.amount) : null,
  });
  const isEpic = windValueScore.stars >= 4.5;

  // Budget filter is opt-in via maxPriceUsd. Same hide-card behavior as
  // DealsClient — explore page passes null and never hides.
  if (maxPriceUsd != null && origin) {
    if (unavailable) return null;
    if (price && parseFloat(price.amount) > maxPriceUsd) return null;
  }

  const dateRange = formatDateRange(depart, returnDate);
  const priceCurrency = price?.currency ?? "";
  const priceAmount = price ? Math.round(parseFloat(price.amount)) : null;

  // Build /flights query for Zone 3. Only include keys that have values so
  // the URL stays clean when origin is empty (link target still navigates,
  // and FlightsClient handles the missing-origin error case explicitly).
  const flightHref = (() => {
    const params = new URLSearchParams();
    if (origin) params.set("origin", origin);
    params.set("destination", ranked.spot.nearestAirport);
    if (depart) params.set("depart", depart);
    if (returnDate) params.set("return", returnDate);
    params.set("spot", ranked.spot.id);
    return `/flights?${params.toString()}`;
  })();

  return (
    <div className="bg-surface-container-low rounded-2xl border border-outline-variant/10 hover:border-primary/30 transition-all duration-300 overflow-hidden group">
      <div className="h-1 bg-gradient-to-r from-primary to-tertiary opacity-60 group-hover:opacity-100 transition-opacity" />

      <div className="p-6">
        <Link
          href={`/spots/${ranked.spot.id}`}
          className="flex items-start justify-between mb-4"
        >
          <div className="flex items-center gap-3">
            <span className="text-2xl font-headline font-bold text-primary italic">
              #{String(rank).padStart(2, "0")}
            </span>
            <div>
              <h3 className="text-xl font-headline font-bold tracking-tight">
                {ranked.spot.name}
              </h3>
              <div className="flex items-center gap-2 mt-0.5">
                <span className="text-xs text-on-surface-variant">
                  {ranked.spot.country}
                </span>
                <span className="w-1 h-1 bg-outline-variant rounded-full" />
                <span
                  className={`text-[10px] uppercase font-bold ${getSkillColor(skill)}`}
                >
                  {skill}
                </span>
              </div>
            </div>
          </div>

          <div className="flex flex-col items-end gap-1">
            <StarRating score={windValueScore.stars} showNumeric />
            {isEpic && (
              <span className="text-[9px] uppercase tracking-widest font-bold text-primary">
                Epic
              </span>
            )}
          </div>
        </Link>

        <div className="grid grid-cols-3 gap-4 mb-4">
          {/* Zone 1 — WIND. Flag + cardinal direction sit on a single
              chip so the country/wind context reads as one element. */}
          <Link
            href={`/spots/${ranked.spot.id}`}
            className={`rounded-xl p-3 transition-colors block border-2 ${
              sortMode === "windOnly"
                ? "bg-primary/10 border-primary/80 shadow-md"
                : "bg-black/40 border-transparent hover:border-outline-variant/20 hover:bg-black/20"
            }`}
          >
            <span className="text-[10px] text-on-surface-variant uppercase font-bold tracking-widest block mb-1">
              Wind
            </span>
            <div className="flex items-baseline gap-1">
              <span className="text-2xl font-headline font-bold">
                {Math.round(ranked.avgWindSpeedKts)}
              </span>
              <span className="text-xs text-on-surface-variant">
                –{Math.round(ranked.peakWindSpeedKts)} kts
              </span>
            </div>
            <div className="flex items-center gap-1.5 mt-1">
              <span className="inline-flex items-center gap-1 rounded-full bg-surface-container-high px-2 py-0.5 text-[10px] font-medium text-on-surface">
                {flag && <span className="text-sm leading-none">{flag}</span>}
                <span>{windDir}</span>
              </span>
            </div>
            <span className="text-[10px] text-on-surface-variant block mt-1">
              {ridePct}% riding time
            </span>
          </Link>

          {/* Zone 2 — WIND VALUE. Star score + the math, so the rating is
              self-explanatory: wind avg × best flight price = value. */}
          <Link
            href={`/spots/${ranked.spot.id}`}
            className={`rounded-xl p-3 transition-colors block border-2 ${
              sortMode === "windValue"
                ? "bg-primary/10 border-primary/80 shadow-md"
                : "bg-black/40 border-transparent hover:border-outline-variant/20 hover:bg-black/20"
            }`}
          >
            <span className="text-[10px] text-on-surface-variant uppercase font-bold tracking-widest block mb-1">
              Wind Value
            </span>
            <div className="flex items-baseline gap-1">
              <span className="text-2xl font-headline font-bold text-primary">
                {windValueScore.stars.toFixed(1)}
              </span>
              <span className="text-xs text-on-surface-variant">/ 5</span>
            </div>
            <span className="text-[10px] text-on-surface-variant">
              {Math.round(ranked.avgWindSpeedKts)} kts
              {priceAmount != null
                ? ` × ${priceCurrency} ${priceAmount}`
                : " × flight"}
            </span>
            <div className="h-1 bg-surface-container-highest rounded-full overflow-hidden mt-1">
              <div
                className="h-full bg-primary rounded-full"
                style={{ width: `${(windValueScore.stars / 5) * 100}%` }}
              />
            </div>
          </Link>

          {/* Zone 3 — FLIGHT. Click target is a separate page (/flights) with
              full carrier + stop + duration + book CTA. The card stays lean. */}
          <Link
            href={flightHref}
            className={`rounded-xl p-3 transition-colors block border-2 ${
              sortMode === "bestPrice"
                ? "bg-tertiary/10 border-tertiary/80 shadow-md"
                : "bg-black/40 border-transparent hover:border-outline-variant/20 hover:bg-black/20"
            } ${
              deal.tier === "steal" 
                ? "!border-error/80" 
                : deal.tier === "deal" 
                  ? "!border-primary/80" 
                  : ""
            }`}
          >
            <div className="flex items-center justify-between mb-1">
              <span className="text-[10px] text-on-surface-variant uppercase font-bold tracking-widest">
                Flight
              </span>
              {deal.tier !== "normal" && (
                <span
                  className={`text-[9px] uppercase tracking-widest font-bold px-1.5 py-0.5 rounded ${
                    deal.tier === "steal"
                      ? "bg-error text-on-error"
                      : deal.tier === "deal"
                        ? "bg-primary text-on-primary"
                        : "text-on-surface-variant"
                  }`}
                >
                  {deal.tier === "steal"
                    ? `Steal · ${deal.discountPct}% off`
                    : deal.tier === "deal"
                      ? `Deal · ${deal.discountPct}% off`
                      : "Good price"}
                </span>
              )}
            </div>
            <div className="flex items-baseline gap-1 min-h-[32px] items-center">
              {origin ? (
                <FlightPriceChip
                  status={
                    loading
                      ? "loading"
                      : unavailable || !price
                        ? "unavailable"
                        : "price"
                  }
                  price={price}
                  size="sm"
                  noLink
                />
              ) : (
                <span className="text-[11px] text-on-surface-variant leading-tight inline-flex items-center gap-1">
                  <span className="material-symbols-outlined text-sm">arrow_upward</span>
                  Enter airport above
                </span>
              )}
            </div>
            {quartiles && deal.tier !== "normal" && price && (
              <span className="text-[10px] text-on-surface-variant block line-through">
                Usually {Math.round(quartiles.median)} {quartiles.currency}
              </span>
            )}
            <span className="text-[10px] text-on-surface-variant block">
              {origin
                ? `${origin} → ${ranked.spot.nearestAirport} · ${tripDays}n`
                : `${tripDays} nights`}
            </span>
            {dateRange && (
              <span className="text-[10px] text-on-surface-variant block">
                {dateRange}
              </span>
            )}
            <span className="text-[10px] uppercase tracking-widest font-bold text-primary block mt-2 group-hover:underline">
              View flight →
            </span>
          </Link>
        </div>

        {ranked.kiteableDays != null &&
          ranked.totalDays != null &&
          ranked.totalDays > 0 && (
            <Link
              href={`/spots/${ranked.spot.id}`}
              className="text-xs text-on-surface-variant block hover:text-on-surface transition-colors"
            >
              <span className="font-semibold">
                {ranked.kiteableDays} of {ranked.totalDays} days
              </span>{" "}
              ≥ {ranked.minWindKts} kts during your trip
            </Link>
          )}
      </div>
    </div>
  );
}
