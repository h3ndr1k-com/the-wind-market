"use client";

import Link from "next/link";
import { useMemo } from "react";
import type { FlightPrice, KiteSpot } from "@/types";
import {
  calculateWindDealScore,
  flightValueStars,
  kiteableHoursPct,
} from "@/lib/scoring";
import { useUsdConversion } from "@/hooks/useUsdConversion";
import { degreesToCardinal } from "@/lib/utils";
import { countryToFlag } from "@/lib/country-flag";
import { airportCityLabel } from "@/lib/airports";
import {
  destinationDisplayName,
  formatTransferLabel,
  representativeAirport,
  type RankedDestination,
} from "@/lib/destinations";
import {
  formatViaAirportLabel,
  spotAirportDistanceKm,
} from "@/lib/spot-airports";
import { useFlightPrice } from "@/hooks/useFlightPrice";
import { useRegisterPrice } from "@/contexts/price-registry";
import { formatCurrencyAmount } from "@/lib/currencies";
import { estimateRouteFareUsd } from "@/lib/price-estimate";
import {
  resolveCardFare,
  quotedFareUsd,
  shouldShowEstimateLabel,
  usableQuoteAmount,
  resolveDestinationFlightCta,
  appendQuotedHandoffParams,
} from "@/lib/destination-card-fare";
import { rankAdjustedFare } from "@/lib/deal-sort";
import { formatStopsLabel, worstStops } from "@/lib/flight-stops";
import {
  routePriceComparison,
  typicalPriceUnavailableReason,
} from "@/lib/route-price-comparison";
import {
  buildBookingUrl,
  buildGoogleFlightsUrl,
} from "@/lib/booking-links";
import { StarRating } from "@/components/ui/star-rating";
import { riderSessionLabel, type RiderThreshold } from "@/lib/rider-threshold";

type SortMode = "windValue" | "windOnly" | "bestPrice";

interface DestinationCardProps {
  ranked: RankedDestination;
  rank: number;
  tripDays: number;
  origin: string;
  depart: string | null;
  returnDate: string | null;
  sortMode?: SortMode;
  // Max Stops preference (0=nonstop, 1, 2, null=any). Threaded into the
  // per-card useFlightPrice fallback and the /flights link.
  maxStops?: number | null;
  // Max one-way flight duration (hours), null=no cap. Checked post-price
  // against outboundDurationMin/returnDurationMin — duration isn't a Duffel
  // search param, so this is a pure display-side filter, not a fetch cap.
  ridePctOverride?: number | null;
  /** Min kts for fallback ride % when ridePctOverride is absent (default 12). */
  minWindKts?: number;
  // Wind Value computed in the parent's sort pass. When provided, the card
  // renders this exact value instead of recomputing — guarantees monotonic
  // top-to-bottom Wind Values even as fares refresh out of band.
  windValueOverride?: number;
  riderThreshold?: RiderThreshold;
  // Parent-injected price (batch). undefined = card fetches; null = parent
  // confirms unavailable; FlightPrice = use this.
  injectedPrice?: FlightPrice | null;
  // Airport IATA the injected/live fare is for when cheapest-of-alts picked
  // something other than representativeAirport (e.g. BRI vs BDS).
  pricedAirport?: string;
  // True when the parent's batched fetcher already has this route in flight.
  // Suppresses the per-card useFlightPrice call so we don't double-fire the
  // same /api/flights/price URL and trip the 120/min rate limiter. See the
  // priceRoutes effect in DealsClient — this is what flipped the page from
  // "7 priced, 3 stuck on Skyscanner fallback" to "all 10 resolve".
  inBatch?: boolean;
  /** Display currency for live quotes (ISO 4217). Defaults via useFlightPrice. */
  currency?: string;
  // Quiet live refresh still running for this card's cohort. Estimate chips
  // stay visible in the trip currency; this flag softens "fare pending" copy
  // so users know a Duffel quote may still land without clicking through.
  liveFarePending?: boolean;
}

function formatDateRange(
  depart: string | null,
  returnDate: string | null,
): string | null {
  if (!depart) return null;
  const d = parseISO(depart);
  const r = returnDate ? parseISO(returnDate) : null;
  if (!d) return null;
  if (!r)
    return d.toLocaleDateString(undefined, { month: "short", day: "numeric" });
  return `${d.toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
  })} → ${r.toLocaleDateString(undefined, { month: "short", day: "numeric" })}`;
}

function parseISO(iso: string): Date | null {
  const d = new Date(iso + "T12:00:00");
  return Number.isNaN(d.getTime()) ? null : d;
}

function priceAgeLabel(checkedAt: string | undefined): string | null {
  if (!checkedAt) return null;
  const ageMs = Date.now() - new Date(checkedAt).getTime();
  if (!Number.isFinite(ageMs)) return null;
  const minutes = Math.max(0, Math.round(ageMs / 60_000));
  if (minutes < 2) return "Price checked just now";
  if (minutes < 60) return `Price checked ${minutes}m ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 48) return `Price checked ${hours}h ago`;
  return `Price checked ${Math.round(hours / 24)}d ago`;
}

// Display title for the card. Small-island countries (Aruba, Bonaire, Cape
// Verde, etc.) use the country name; everywhere else uses the most common
// `closestCity` among constituent spots, parentheticals stripped. See
// `destinationDisplayName` in @/lib/destinations for the full rule set.
function destinationLabel(ranked: RankedDestination): string {
  return destinationDisplayName(ranked.destination);
}

function EstimatedFare({
  usd,
  currency,
  className,
  pendingLive,
}: {
  usd: number;
  currency: string;
  className: string;
  pendingLive?: boolean;
}) {
  const { amount, loading } = useUsdConversion(usd, currency);
  const displayAmount = amount ?? usd;
  const displayCurrency = amount != null ? currency : "USD";
  return (
    <span
      className={className}
      title={
        pendingLive
          ? "Estimated fare — checking live quote"
          : "Estimated fare, not a live quote"
      }
    >
      <span className="text-[10px] font-bold uppercase tracking-wider text-on-surface-variant mr-1">
        est.
      </span>
      {loading ? (
        <span className="inline-block h-4 w-16 rounded bg-surface-container animate-pulse align-middle" />
      ) : (
        formatCurrencyAmount(Math.round(displayAmount), displayCurrency)
      )}
    </span>
  );
}

export function DestinationCard({
  ranked,
  rank,
  tripDays,
  origin,
  depart,
  returnDate,
  sortMode,
  maxStops = null,
  ridePctOverride,
  minWindKts = 12,
  windValueOverride,
  riderThreshold,
  injectedPrice,
  pricedAirport,
  inBatch = false,
  currency: displayCurrency,
  liveFarePending = false,
}: DestinationCardProps) {

  const { destination, best, spots, hasTransfer, spotCount } = ranked;
  const primaryAirport = representativeAirport(destination);
  // Prefer the airport the batch picked as cheapest when alts were priced.
  const commercialAirport = (pricedAirport || primaryAirport).toUpperCase();
  const viaLabel =
    pricedAirport &&
    pricedAirport.toUpperCase() !== primaryAirport.toUpperCase()
      ? formatViaAirportLabel(
          pricedAirport,
          spotAirportDistanceKm(best.spot, pricedAirport),
        )
      : null;
  const flag = countryToFlag(destination.country);
  const windDir = degreesToCardinal(best.dominantDirection);
  const sessionLabel = riderThreshold
    ? riderSessionLabel(riderThreshold, best.forecast.length > 0 ? best.avgWindSpeedKts : null)
    : null;

  // Same injected-price short-circuit as SpotDealCard. Extended with `inBatch`:
  // when the parent batch already covers this route, short-circuit the per-card
  // fetch (origin=null) AND skip the per-card registry write (spotId=undefined)
  // so the only writer is the batch's injected-price path below.
  const hasInjected = injectedPrice !== undefined;
  const awaitingBatch = inBatch && !hasInjected;
  const estimateUsd = useMemo(
    () =>
      origin && commercialAirport
        ? estimateRouteFareUsd(origin, commercialAirport, {
            oneWay: !returnDate,
          })
        : null,
    [origin, commercialAirport, returnDate],
  );
  const live = useFlightPrice({
    origin: hasInjected || inBatch ? null : origin || null,
    destination: commercialAirport,
    depart,
    returnDate,
    maxStops,
    currency: displayCurrency,
    spotId: hasInjected || inBatch ? undefined : destination.id,
  });
  const price = hasInjected ? injectedPrice : live.price;
  const liveAmount =
    price != null && Number.isFinite(parseFloat(price.amount))
      ? parseFloat(price.amount)
      : null;
  const fare = resolveCardFare({
    liveAmount,
    estimateUsd,
    hasQuote: price != null,
    isMock: price?.isMock,
  });
  // Pulse only when there is no quote AND no estimate. Live/batch fetches
  // must not hide a modeled fare behind a skeleton.
  const loading =
    fare == null &&
    (hasInjected ? false : awaitingBatch || live.loading);
  // Broadcast injected branch to PriceRegistry (same pattern as SpotDealCard).
  const registeredPrice: number | null | undefined = hasInjected
    ? injectedPrice
      ? parseFloat(injectedPrice.amount)
      : null
    : undefined;
  useRegisterPrice(destination.id, registeredPrice);

  const flightValue =
    fare != null
      ? flightValueStars(
          fare.amount,
          fare.kind === "live" ? (price?.median90d ?? null) : null,
          fare.kind === "live" ? (price?.sampleCount ?? 0) : 0,
          price?.typicalSource ?? null,
        )
      : null;

  const priceComparison = fare?.kind === "live" && price
    ? routePriceComparison({
        amount: fare.amount,
        median90d: price.median90d,
        sampleCount: price.sampleCount,
        isMock: price.isMock,
        typicalSource: price.typicalSource,
      })
    : null;
  const typicalUnavailableLabel =
    fare?.kind === "live" && price && !priceComparison
      ? typicalPriceUnavailableReason({
          isMock: price.isMock,
          median90d: price.median90d,
          sampleCount: price.sampleCount,
        })
      : null;

  const computedRidePct = useMemo(
    () => kiteableHoursPct(best.forecast, minWindKts, best.spot.id),
    [best.forecast, best.spot.id, minWindKts],
  );
  const ridePct = ridePctOverride ?? computedRidePct;
  // Display formatting: 1 decimal place. The climatology+live blend in
  // /deals produces floats like 49.98000000001 (FP noise); we want "50.0".
  // Keep `ridePct` precise so ROI math and the RidingTimeIcons mapping
  // aren't degraded — only round at the rendering site.
  const ridePctDisplay = ridePct.toFixed(1);

  // Wind-deal rating on the card. Best Value list order ranks on this same
  // displayStars value so #1 matches the highest Wind Value users see.
  // Live quotes use a stop-adjusted fare (same rule as /deals sort) so a
  // cheap multi-stop does not inflate Wind Value vs shorter itineraries.
  const rawFare = quotedFareUsd(price) ?? estimateUsd;
  const quoteStops = price
    ? worstStops(price.outboundStops, price.returnStops)
    : null;
  const windDealScore = calculateWindDealScore({
    ridePct,
    flightCost: price
      ? (rankAdjustedFare(rawFare, quoteStops) ?? rawFare)
      : rawFare,
    discountPct: fare?.kind === "live" ? (price?.discountPct ?? 0) : 0,
  });
  const windValueStars =
    windValueOverride != null && Number.isFinite(windValueOverride)
      ? windValueOverride
      : windDealScore.displayStars;
  const isEpic = ridePct >= 80;

  const dateRange = formatDateRange(depart, returnDate);
  const priceCurrency = price?.currency ?? displayCurrency ?? "USD";
  // Prefer the quote object amount (batch/refresh/TP/Duffel), not fare.kind alone.
  const quoteAmount = usableQuoteAmount(price);
  const priceAmount = quoteAmount != null ? Math.round(quoteAmount) : null;
  // Live Duffel / sample fares must never wear the "est." chip — only the
  // distance-model placeholder (and only while a live quote may still land).
  const showEstimate = shouldShowEstimateLabel({
    fare,
    isMock: price?.isMock,
  });
  const estimateAwaitingLive =
    liveFarePending && showEstimate && (injectedPrice === null || injectedPrice === undefined);
  const flightCta = resolveDestinationFlightCta({ price, fare });

  const checkedLabel = priceAgeLabel(price?.priceCheckedAt);

  // Per-leg stops label. "Nonstop" only when BOTH legs are nonstop; otherwise
  // spell out each leg (omitting a leg whose stops we don't know). A round-trip
  // showing only outbound=0 must NOT read "Nonstop" when the return has stops.
  const stopsLabel = formatStopsLabel(price?.outboundStops, price?.returnStops);

  // First constituent spot with a transfer drives the badge.
  const transferSpot: KiteSpot | undefined = hasTransfer
    ? spots.find((r) => r.spot.transfer != null)?.spot
    : undefined;

  const flightHref = (() => {
    const params = new URLSearchParams();
    if (origin) params.set("origin", origin);
    params.set("destination", commercialAirport);
    if (depart) params.set("depart", depart);
    if (returnDate) params.set("return", returnDate);
    if (maxStops != null) params.set("max_stops", String(maxStops));
    params.set("spot", best.spot.id);
    // Real FlightPrice (injected or live) → hand quoted_* so Check flight can
    // still show details when Duffel returns empty. Never pass distance-model
    // estimates — those are not bookable itineraries.
    if (flightCta.attachQuoted && price && quoteAmount != null) {
      appendQuotedHandoffParams(params, price, quoteAmount);
    }
    return `/flights?${params.toString()}`;
  })();

  // All card navigation now lands on the spot detail page (the best
  // constituent of the destination cluster). The cluster-level
  // /destinations/[id] page is paused — it added a disambiguation step
  // users didn't need, since the strongest spot is what they want to plan
  // around anyway. spot-detail has the full forecast, kiteable hours,
  // and trip planner — everything the cluster page surfaced and more.
  const spotHref = (() => {
    const params = new URLSearchParams();
    if (depart) params.set("depart", depart);
    if (returnDate) params.set("return", returnDate);
    if (origin) params.set("origin", origin);
    if (priceAmount != null) params.set("price", String(priceAmount));
    // Preserve the exact displayed score. The detail page has a different
    // forecast aggregation window, so recomputing there caused 4.7 → 3.1.
    params.set("wind_value", windValueStars.toFixed(1));
    const qs = params.toString();
    return qs ? `/spots/${best.spot.id}?${qs}` : `/spots/${best.spot.id}`;
  })();
  const destinationHref = spotHref;

  // Focused wind page (forecast + by-month) — the wind equivalent of the
  // /flights "Check flight" page.
  const windHref = (() => {
    const params = new URLSearchParams();
    params.set("spot", best.spot.id);
    if (depart) params.set("depart", depart);
    if (returnDate) params.set("return", returnDate);
    if (origin) params.set("origin", origin);
    return `/wind?${params.toString()}`;
  })();

  // Skyscanner CTA fallback for when Duffel returns no inventory — market-
  // aware (YUL → skyscanner.ca / CAD). Google Flights is the secondary CTA.
  const skyscannerHref = origin
    ? buildBookingUrl({
        origin,
        destination: commercialAirport,
        depart,
        returnDate,
        maxStops,
      })
    : null;
  const googleFlightsHref = origin
    ? buildGoogleFlightsUrl({
        origin,
        destination: commercialAirport,
        depart,
        returnDate,
      })
    : null;

  // Pure distance estimates must not promise Check flight → empty /flights.
  // Real quotes keep /flights + quoted_*; estimates deep-link Skyscanner.
  const zone3UsesSkyscanner =
    flightCta.mode === "skyscanner" && skyscannerHref != null;
  const zone3Href = zone3UsesSkyscanner ? skyscannerHref : flightHref;
  const zone3Label = zone3UsesSkyscanner ? "Search Skyscanner" : "Check flight";

  const constituentLabel =
    spotCount === 1 ? "" : `${spotCount} spots`;

  const displayName = destinationLabel(ranked);

  // When this card's trip window is past the live-forecast horizon, its wind
  // rating comes from climatology (typical-for-that-month), not a live
  // forecast. Surface the month so the result doesn't look like it disagrees
  // with the spot page's "next 14 days" widgets. Mirrors the spot-detail tile.
  const climatologyMonth = (() => {
    if (!depart) return null;
    const d = parseISO(depart);
    if (!d) return null;
    const horizon = new Date();
    horizon.setDate(horizon.getDate() + 16);
    return d > horizon
      ? d.toLocaleDateString(undefined, { month: "short" })
      : null;
  })();

  return (
    <div className="bg-surface-container-low rounded-2xl border-2 border-white/35 hover:border-white/60 shadow-lg shadow-black/20 transition-all duration-300 overflow-hidden group">
      <div className="h-1 bg-gradient-to-r from-primary to-tertiary opacity-80 group-hover:opacity-100 transition-opacity" />

      <div className="p-4 sm:p-6">
        <Link
          href={destinationHref}
          className="flex items-start justify-between mb-3 sm:mb-4"
        >
          <div className="flex items-center gap-3">
            <span className="text-2xl font-headline font-bold text-primary italic">
              #{String(rank).padStart(2, "0")}
            </span>
            <div>
              <h3 className="text-xl font-headline font-bold tracking-tight">
                {displayName}
              </h3>
              <div className="flex items-center gap-2 mt-0.5 flex-wrap">
                <span className="text-xs text-on-surface-variant">
                  {destination.country}
                </span>
                {constituentLabel && (
                  <>
                    <span className="w-1 h-1 bg-outline-variant rounded-full" />
                    <span className="text-xs font-semibold text-on-surface-variant">
                      {constituentLabel}
                    </span>
                  </>
                )}
                {climatologyMonth && (
                  <>
                    <span className="w-1 h-1 bg-outline-variant rounded-full" />
                    <span className="inline-flex items-center px-1.5 py-0.5 rounded-md bg-tertiary/15 border border-tertiary/40 text-xs font-semibold text-tertiary leading-none">
                      Typical {climatologyMonth}
                    </span>
                  </>
                )}
              </div>
            </div>
          </div>

          {isEpic && (
            <div className="flex flex-col items-end gap-1">
              <span className="text-[9px] uppercase tracking-widest font-bold text-primary px-2 py-1 rounded-full bg-primary/10">
                Epic
              </span>
            </div>
          )}
        </Link>

        <div className="flex flex-col gap-2 sm:grid sm:grid-cols-3 sm:gap-4 mb-3 sm:mb-4">
          {/* Zone 1 — WIND VALUE → spot detail page (skips cluster level) */}
          <Link
            href={spotHref}
            className={`rounded-xl p-3 transition-colors block border-2 ${
              sortMode === "windValue"
                ? "bg-primary/10 border-primary/80 shadow-md"
                : "bg-surface-container-high/60 border-transparent hover:border-outline-variant/30 hover:bg-surface-container-high"
            }`}
          >
            <div className="flex items-center justify-between gap-3 sm:block">
              <div className="flex items-center gap-2 sm:block">
                <span className="text-lg sm:text-xs text-on-surface sm:text-on-surface-variant font-headline font-bold sm:block sm:mb-1 shrink-0 w-[96px] sm:w-auto">
                  Wind value
                </span>
                <div className="sm:mb-1">
                  <StarRating score={windValueStars} size="sm" />
                </div>
              </div>
            </div>
            <div className="flex items-baseline gap-1 mt-1 sm:mt-0">
              <span className="text-lg sm:text-xl font-headline font-bold text-primary tabular-nums">
                {windValueStars.toFixed(1)}
              </span>
              <span className="text-xs text-on-surface-variant">/ 5</span>
            </div>
            <span className="text-xs text-on-surface-variant block mt-0.5">
              {priceAmount != null
                ? "Wind and flight value"
                : estimateAwaitingLive
                  ? "Wind value · checking fare"
                  : showEstimate
                    ? "Wind value · estimated fare"
                    : "Wind value · fare pending"}
            </span>
            {sessionLabel && (
              <span className="text-[10px] font-semibold text-primary block mt-1" title="Estimated from your gear and rider weight; local conditions also matter.">
                {sessionLabel}
              </span>
            )}
            <div className="flex items-baseline justify-end mt-1 sm:mt-0">
              <span className="inline-flex items-center gap-0.5 text-[10px] font-bold uppercase tracking-wider text-primary whitespace-nowrap shrink-0">
                Go to spot
                <span className="material-symbols-outlined text-[14px] leading-none transition-transform duration-200 group-hover:translate-x-0.5">
                  arrow_forward
                </span>
              </span>
            </div>
          </Link>

          {/* Zone 2 — WIND */}
          <Link
            href={windHref}
            className={`rounded-xl p-3 transition-colors block border-2 ${
              sortMode === "windOnly"
                ? "bg-primary/10 border-primary/80 shadow-md"
                : "bg-surface-container-high/60 border-transparent hover:border-outline-variant/30 hover:bg-surface-container-high"
            }`}
          >
            <div className="flex items-center justify-between gap-3 sm:block">
              <div className="flex items-center gap-2 sm:block">
                <span className="text-lg sm:text-xs text-on-surface sm:text-on-surface-variant font-headline font-bold sm:block sm:mb-1 shrink-0 w-[96px] sm:w-auto">
                  Wind
                </span>
                <div className="sm:mb-1">
                  <RidingTimeIcons pct={ridePct} />
                </div>
              </div>
              <div className="flex items-baseline gap-1 shrink-0">
                <span className="text-lg sm:text-xl font-headline font-bold tabular-nums">
                  {ridePctDisplay}%
                </span>
                <span className="hidden sm:inline text-[10px] text-on-surface-variant">
                  {climatologyMonth ? "of a 10h day" : "of daylight hours"}
                </span>
              </div>
            </div>
            <span className="text-xs text-on-surface-variant block mt-1 sm:mt-0">
              {best.avgWindSpeedKts > 0 || best.peakWindSpeedKts > 0
                ? `avg ${Math.round(best.avgWindSpeedKts)}–${Math.round(best.peakWindSpeedKts)} kts`
                : "avg kts: —"}
              {windDir ? ` · ${windDir}` : ""}
              {flag ? ` ${flag}` : ""}
            </span>
            <div className="flex items-baseline justify-end mt-1 sm:mt-0">
              <span className="inline-flex items-center gap-0.5 text-[10px] font-bold uppercase tracking-wider text-primary whitespace-nowrap shrink-0">
                Check wind
                <span className="material-symbols-outlined text-[14px] leading-none transition-transform duration-200 group-hover:translate-x-0.5">
                  arrow_forward
                </span>
              </span>
            </div>
          </Link>

          {/* Zone 3 — FLIGHT (Skyscanner primary; Google Flights secondary when estimate CTA) */}
          <div className="min-w-0">
          <Link
            href={zone3Href}
            {...(zone3UsesSkyscanner
              ? { target: "_blank" as const, rel: "noopener noreferrer" }
              : {})}
            className={`rounded-xl p-3 transition-colors block border-2 ${
              sortMode === "bestPrice"
                ? "bg-tertiary/10 border-tertiary/80 shadow-md"
                : "bg-surface-container-high/60 border-transparent hover:border-outline-variant/30 hover:bg-surface-container-high"
            } ${price?.isDeal ? "!border-primary/80" : ""}`}
          >
            <div className="flex items-center justify-between gap-3 sm:block">
              <div className="flex items-center gap-2 sm:block">
                <span className="text-lg sm:text-xs text-on-surface sm:text-on-surface-variant font-headline font-bold sm:block sm:mb-1 shrink-0 w-[96px] sm:w-auto">
                  Flight
                </span>
                <div className="sm:mb-1">
                  <PriceValueIcons stars={flightValue} />
                </div>
              </div>
              {origin && (
                <div className="flex items-baseline gap-1 shrink-0 sm:hidden">
                  {priceAmount != null ? (
                    <div className="text-right">
                      {price?.isMock && (
                        <span className="block text-[10px] text-on-surface-variant">Sample price</span>
                      )}
                      <span className="text-lg font-headline font-bold tabular-nums whitespace-nowrap">
                        {formatCurrencyAmount(priceAmount, priceCurrency)}
                      </span>
                    </div>
                  ) : showEstimate && fare ? (
                    <EstimatedFare
                      usd={fare.amount}
                      currency={priceCurrency}
                      pendingLive={estimateAwaitingLive}
                      className="text-lg font-headline font-bold tabular-nums whitespace-nowrap text-on-surface-variant"
                    />
                  ) : loading ? (
                    <span className="inline-block h-5 w-20 rounded bg-surface-container animate-pulse" aria-label="Loading fare" />
                  ) : skyscannerHref ? (
                    <div className="flex flex-col items-end gap-0.5">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.preventDefault();
                          e.stopPropagation();
                          window.open(skyscannerHref, "_blank", "noopener,noreferrer");
                        }}
                        className="text-[11px] font-bold uppercase tracking-wider text-primary hover:underline cursor-pointer"
                      >
                        Find on Skyscanner →
                      </button>
                      {googleFlightsHref && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.preventDefault();
                            e.stopPropagation();
                            window.open(googleFlightsHref, "_blank", "noopener,noreferrer");
                          }}
                          className="text-[10px] font-semibold text-on-surface-variant hover:text-primary hover:underline cursor-pointer"
                        >
                          Google Flights →
                        </button>
                      )}
                    </div>
                  ) : (
                    <span className="text-lg font-headline font-bold tabular-nums">—</span>
                  )}
                </div>
              )}
            </div>
            {origin ? (
              <>
                <div className="hidden sm:flex items-baseline justify-between gap-2">
                  <div className="flex items-baseline gap-1 shrink-0">
                    {priceAmount != null ? (
                      <div className="shrink-0">
                        {price?.isMock && (
                          <span className="block text-[10px] text-on-surface-variant">Sample price</span>
                        )}
                        <span className="text-xl font-headline font-bold tabular-nums whitespace-nowrap">
                          {formatCurrencyAmount(priceAmount, priceCurrency)}
                        </span>
                      </div>
                    ) : showEstimate && fare ? (
                      <EstimatedFare
                        usd={fare.amount}
                        currency={priceCurrency}
                        pendingLive={estimateAwaitingLive}
                        className="text-xl font-headline font-bold tabular-nums whitespace-nowrap text-on-surface-variant"
                      />
                    ) : loading ? (
                      <span className="inline-block h-6 w-24 rounded bg-surface-container animate-pulse" aria-label="Loading fare" />
                    ) : skyscannerHref ? (
                      <div className="flex flex-col gap-0.5">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.preventDefault();
                            e.stopPropagation();
                            window.open(skyscannerHref, "_blank", "noopener,noreferrer");
                          }}
                          className="text-xs font-bold uppercase tracking-wider text-primary hover:underline cursor-pointer"
                        >
                          Find on Skyscanner →
                        </button>
                        {googleFlightsHref && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.preventDefault();
                              e.stopPropagation();
                              window.open(googleFlightsHref, "_blank", "noopener,noreferrer");
                            }}
                            className="text-[10px] font-semibold text-on-surface-variant hover:text-primary hover:underline cursor-pointer text-left"
                          >
                            Google Flights →
                          </button>
                        )}
                      </div>
                    ) : (
                      <span className="text-xl font-headline font-bold">—</span>
                    )}
                  </div>
                  <span className="text-lg font-headline font-bold text-on-surface leading-none truncate min-w-0">
                    {airportCityLabel(origin)} → {airportCityLabel(commercialAirport)}
                  </span>
                </div>
                <div
                  className="text-[10px] text-on-surface-variant mt-1"
                  title="90-day median of observed route prices; dates and trip lengths vary"
                >
                  {priceComparison ? (
                    <>
                      <span className="block whitespace-nowrap">
                        {priceComparison.prefix === "Typical observed route price"
                          ? `Typical ${formatCurrencyAmount(priceComparison.typicalAmount, priceCurrency)}`
                          : `${priceComparison.prefix}: ${formatCurrencyAmount(priceComparison.typicalAmount, priceCurrency)}`}
                      </span>
                      <span className="block font-semibold">{priceComparison.label}</span>
                    </>
                  ) : typicalUnavailableLabel ? (
                    typicalUnavailableLabel
                  ) : null}
                </div>
                <div className="text-on-surface-variant leading-tight tabular-nums text-[10px] sm:text-[9px] mt-1 sm:mt-0 sm:text-right flex items-center gap-1.5 sm:justify-end flex-wrap">
                  <span>
                    {origin} → {commercialAirport} · {tripDays}n
                  </span>
                  {price && stopsLabel && (
                    <span
                      className={`inline-flex items-center px-1.5 py-0.5 rounded-full border text-[9px] font-bold uppercase tracking-widest leading-none ${
                        stopsLabel === "Nonstop"
                          ? "bg-primary/15 border-primary/40 text-primary"
                          : "bg-surface-dim/60 border-outline-variant/40 text-on-surface-variant"
                      }`}
                    >
                      {stopsLabel}
                    </span>
                  )}
                  {price && (
                    <span className="inline-flex items-center px-1.5 py-0.5 rounded-full bg-primary/15 border border-primary/40 text-[9px] font-bold uppercase tracking-widest text-primary leading-none">
                      {price.isRoundTrip ? "Round-trip" : "One-way"}
                    </span>
                  )}
                </div>
                {price?.stopsExceedFilter && (
                  <span className="block text-[9px] text-on-surface-variant/70 italic mt-0.5 sm:text-right">
                    no nonstop available
                  </span>
                )}
                {checkedLabel && (
                  <span className="block text-[9px] text-on-surface-variant mt-0.5 sm:text-right">
                    {checkedLabel}
                  </span>
                )}
              </>
            ) : (
              <span className="text-[10px] text-on-surface-variant block mt-1 sm:mt-0">
                Enter airport · {tripDays} nights
              </span>
            )}
            {(dateRange || origin) && (
              <div className="flex items-baseline justify-between gap-2 mt-1 sm:mt-0">
                {dateRange ? (
                  <span className="text-[10px] text-on-surface-variant truncate">
                    {dateRange}
                  </span>
                ) : (
                  <span />
                )}
                {origin && (
                  <span className="inline-flex items-center gap-0.5 text-[10px] font-bold uppercase tracking-wider text-primary whitespace-nowrap shrink-0">
                    {zone3Label}
                    <span className="material-symbols-outlined text-[14px] leading-none transition-transform duration-200 group-hover:translate-x-0.5">
                      arrow_forward
                    </span>
                  </span>
                )}
              </div>
            )}
            {viaLabel && (
              <div className="mt-1.5 flex justify-start sm:justify-end">
                <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full bg-surface-dim/60 border border-outline-variant/40 text-[9px] font-bold uppercase tracking-widest text-on-surface-variant leading-none whitespace-nowrap">
                  <span className="material-symbols-outlined text-[10px] leading-none">
                    directions_car
                  </span>
                  {viaLabel}
                </span>
              </div>
            )}
            {!viaLabel && transferSpot?.transfer && (
              <div className="mt-1.5 flex justify-start sm:justify-end">
                <TransferBadge transfer={transferSpot.transfer} />
              </div>
            )}
          </Link>
          {zone3UsesSkyscanner && googleFlightsHref && (
            <a
              href={googleFlightsHref}
              target="_blank"
              rel="noopener noreferrer"
              className="mt-1.5 inline-flex text-[10px] font-semibold text-on-surface-variant hover:text-primary hover:underline sm:justify-end sm:ml-auto sm:block sm:text-right"
              onClick={(e) => e.stopPropagation()}
            >
              Or Google Flights →
            </a>
          )}
          {price?.elsewhereFrom && (
            <p className="mt-1.5 text-[10px] text-on-surface-variant sm:text-right">
              <a
                href={price.elsewhereFrom.deepLinkUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="underline underline-offset-2 hover:text-primary"
              >
                seen from {formatCurrencyAmount(
                  parseFloat(price.elsewhereFrom.amount),
                  price.elsewhereFrom.currency,
                )}{" "}
                on other sites
              </a>
            </p>
          )}
          </div>
        </div>

        {spotCount > 1 && (
          <div className="border-t border-outline-variant/30 pt-3 mt-1 flex flex-wrap gap-1.5">
            <span className="inline-flex items-center px-2 py-1 text-[10px] font-bold uppercase tracking-widest text-on-surface-variant">
              {spotCount} spots:
            </span>
            {spots.map((r) => (
              <Link
                key={r.spot.id}
                href={`/spots/${r.spot.id}`}
                className="inline-flex items-center px-2.5 py-1 rounded-full bg-primary/10 border border-primary/40 text-[10px] font-bold uppercase tracking-widest text-primary hover:bg-primary/20 transition-colors"
              >
                {r.spot.name}
              </Link>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

// ── Visual primitives (card-local, mirror SpotDealCard) ────────────────

function PriceValueIcons({ stars }: { stars: number | null }) {
  const base =
    "flex items-center gap-0.5 font-headline font-bold text-lg sm:text-xl leading-none";
  if (stars == null) {
    return (
      <div className={base} aria-label="Flight value unknown">
        {Array.from({ length: 5 }).map((_, i) => (
          <span key={i} className="text-on-surface-variant/35">
            $
          </span>
        ))}
      </div>
    );
  }
  const clamped = Math.max(0, Math.min(5, stars));
  const rounded = Math.round(clamped * 2) / 2;
  const full = Math.floor(rounded);
  const hasHalf = rounded - full >= 0.5;
  return (
    <div className={base} aria-label={`Flight value ${clamped.toFixed(1)} of 5`}>
      {Array.from({ length: 5 }).map((_, i) => {
        if (i < full) {
          return (
            <span key={i} className="text-primary">
              $
            </span>
          );
        }
        if (i === full && hasHalf) {
          return (
            <span
              key={i}
              className="relative inline-block text-on-surface-variant/35"
            >
              $
              <span className="absolute inset-0 w-1/2 overflow-hidden text-primary">
                $
              </span>
            </span>
          );
        }
        return (
          <span key={i} className="text-on-surface-variant/35">
            $
          </span>
        );
      })}
    </div>
  );
}

function RidingTimeIcons({ pct }: { pct: number }) {
  const filled = Math.max(0, Math.min(5, Math.round(pct / 20)));
  return (
    <div
      className="flex items-center gap-0.5"
      aria-label={`${filled} of 5 wind tier`}
      role="img"
    >
      {Array.from({ length: 5 }).map((_, i) => (
        <span
          key={i}
          className={`material-symbols-outlined text-[12px] sm:text-[18px] leading-none ${
            i < filled ? "text-primary" : "text-on-surface-variant/35"
          }`}
          style={i < filled ? { fontVariationSettings: "'FILL' 1" } : undefined}
        >
          air
        </span>
      ))}
    </div>
  );
}

function TransferBadge({
  transfer,
}: {
  transfer: NonNullable<KiteSpot["transfer"]>;
}) {
  const label = formatTransferLabel(transfer);
  return (
    <span
      className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full bg-surface-dim/60 border border-outline-variant/40 text-[9px] font-bold uppercase tracking-widest text-on-surface-variant leading-none whitespace-nowrap"
      title={
        transfer.notes
          ? `From ${transfer.fromAirport}: ${transfer.notes}`
          : `From ${transfer.fromAirport}`
      }
    >
      <span className="material-symbols-outlined text-[10px] leading-none">
        {transfer.mode === "ferry" || transfer.mode === "boat"
          ? "directions_boat"
          : transfer.mode === "small-plane"
            ? "flight"
            : transfer.mode === "shuttle"
              ? "directions_bus"
              : "directions_car"}
      </span>
      {label}
      {transfer.approxCostUsd != null && (
        <span className="opacity-70">·~${transfer.approxCostUsd}</span>
      )}
    </span>
  );
}
