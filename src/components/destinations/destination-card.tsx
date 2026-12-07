"use client";

import Link from "next/link";
import { useMemo, type ReactNode } from "react";
import type { FlightPrice } from "@/types";
import {
  calculateWindDealScore,
  flightValueStars,
  formatWindDealStars,
  kiteableHoursPct,
  isColdTrip,
} from "@/lib/scoring";
import { airportCityLabel } from "@/lib/airports";
import {
  destinationDisplayName,
  representativeAirport,
  type RankedDestination,
} from "@/lib/destinations";
import { useFlightPrice } from "@/hooks/useFlightPrice";
import { pricingAirportsForDestination } from "@/lib/spot-airports";
import { useRegisterPrice } from "@/contexts/price-registry";
import { formatCurrencyAmount } from "@/lib/currencies";
import { estimateRouteFareUsd } from "@/lib/price-estimate";
import {
  resolveCardFare,
  fareForDealSorting,
  isApproximateDatesQuote,
  usableQuoteAmount,
  resolveDestinationFlightCta,
  appendQuotedHandoffParams,
  liveFareEmptyLabel,
} from "@/lib/destination-card-fare";
import { rankAdjustedFare } from "@/lib/deal-sort";
import { useConvertUsd } from "@/hooks/useConvertUsd";
import { formatCardStopsLabel } from "@/lib/flight-stops";
import { StarRating } from "@/components/ui/star-rating";
import { formatWindScoreDisplay } from "@/lib/format-wind-score";
import type { RiderThreshold } from "@/lib/rider-threshold";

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
  /** Sibling scores on the page (legacy prop; display uses one decimal). */
  windValuePeers?: readonly number[];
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
  /** Live lookups for every airport found no bookable fare for these dates. */
  liveNoFare?: boolean;
  /** Live lookups found only a fare rejected as an outlier. */
  liveFareUnreliable?: boolean;
  /** Live lookup was throttled / errored even after a retry. */
  liveFareRateLimited?: boolean;
  /** Typical route fare (USD, whole party) shown when the quote was hidden. */
  hiddenFareEstimateUsd?: number;
  /** Parent confirmed no bookable fare for this window (not still loading). */
  fareConfirmedUnavailable?: boolean;
  /**
   * The live lookup for this card is over (a fare landed, every airport
   * answered, or the refresh pass finished). Until then the price zone shows
   * a "Searching fares" spinner instead of any estimate. Defaults to
   * !liveFarePending for callers that don't track it.
   */
  liveFareSettled?: boolean;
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

// Display title for the card. Small-island countries (Aruba, Bonaire, Cape
// Verde, etc.) use the country name; everywhere else uses the most common
// `closestCity` among constituent spots, parentheticals stripped. See
// `destinationDisplayName` in @/lib/destinations for the full rule set.
function destinationLabel(ranked: RankedDestination): string {
  return destinationDisplayName(ranked.destination);
}

function SearchingFare() {
  return (
    <span
      className="deal-zone-metric-value deal-zone-searching text-on-surface-variant text-sm"
      data-fare-searching=""
      role="status"
      aria-live="polite"
    >
      <span className="deal-zone-spinner" aria-hidden="true" />
      Searching fares…
    </span>
  );
}

export function DestinationCard({
  ranked,
  rank,
  origin,
  depart,
  returnDate,
  sortMode,
  maxStops = null,
  ridePctOverride,
  minWindKts = 12,
  windValueOverride,
  windValuePeers,
  injectedPrice,
  pricedAirport,
  inBatch = false,
  currency: displayCurrency,
  liveFarePending = false,
  liveNoFare = false,
  liveFareUnreliable = false,
  liveFareRateLimited = false,
  hiddenFareEstimateUsd,
  liveFareSettled,
}: DestinationCardProps) {

  const { destination, best, spots, spotCount } = ranked;
  const primaryAirport = representativeAirport(destination);
  const pricedAirportsParam = useMemo(
    () => pricingAirportsForDestination(primaryAirport, destination.spots).join(","),
    [primaryAirport, destination.spots],
  );
  // Prefer the airport the batch picked as cheapest when alts were priced.
  const commercialAirport = (pricedAirport || primaryAirport).toUpperCase();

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
  const hiddenEstimate = useConvertUsd(
    liveFareUnreliable ? hiddenFareEstimateUsd : null,
    displayCurrency ?? "USD",
  );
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

  // Wind-deal rating on the card. Same fare the chip shows, same number the
  // parent sorted on (override) so #1 is the highest Wind Value users see.
  const fareForScore = fareForDealSorting(
    hasInjected ? injectedPrice : price,
    estimateUsd,
  );
  const windDealScore = calculateWindDealScore({
    ridePct,
    flightCost:
      rankAdjustedFare(fareForScore.flightCost, fareForScore.stops) ??
      fareForScore.flightCost,
    discountPct: fare?.kind === "live" ? (price?.discountPct ?? 0) : 0,
  });
  const windValueStars =
    windValueOverride != null && Number.isFinite(windValueOverride)
      ? windValueOverride
      : windDealScore.displayStars;
  const windValueLabel = formatWindDealStars(windValueStars, windValuePeers);
  const isEpic = ridePct >= 80;

  const dateRange = formatDateRange(depart, returnDate);
  const priceCurrency = price?.currency ?? displayCurrency ?? "USD";
  // Prefer the quote object amount (batch/refresh/TP/Duffel), not fare.kind alone.
  const quoteAmount = usableQuoteAmount(price);
  const priceAmount = quoteAmount != null ? Math.round(quoteAmount) : null;
  // Live Duffel / sample fares must never wear the "est." chip — only the
  // distance-model placeholder (and only while a live quote may still land).
  // A cached fare for other dates in the month is real money but not a quote
  // for this trip — it wears "est." until the exact-date quote replaces it.
  const approxDatesQuote = isApproximateDatesQuote(price);
  // No estimates on cards: a real fare for these exact dates, a spinner while
  // the live lookup runs, or an honest "No live fare" once it's over. The
  // distance model and other-dates cached fares still order cards (parent
  // sort), they are just never shown as a price.
  const realFare = priceAmount != null && !approxDatesQuote;
  const fareSettled = liveFareSettled ?? !liveFarePending;
  const searchingFare = !!origin && !realFare && (!fareSettled || awaitingBatch);
  const noLiveFare = !!origin && !realFare && !searchingFare;
  const flightCta = resolveDestinationFlightCta({ price, fare });

  const cardStopsLabel = formatCardStopsLabel(
    price?.outboundStops,
    price?.returnStops,
  );

  const flightHref = (() => {
    const params = new URLSearchParams();
    if (origin) params.set("origin", origin);
    params.set("destination", commercialAirport);
    if (depart) params.set("depart", depart);
    if (returnDate) params.set("return", returnDate);
    if (maxStops != null) params.set("max_stops", String(maxStops));
    if (displayCurrency) params.set("currency", displayCurrency);
    params.set("spot", best.spot.id);
    // The airports this card priced, so Check flight compares the same set
    // and lands on the same cheapest airport as the card.
    params.set("airports", pricedAirportsParam);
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
    params.set("wind_value", windValueLabel);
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

  const zone3Href = flightHref;
  const zone3Label = "Check flight";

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
    // Driven by the data, not a separate horizon guess (this used 16 days
    // while ranking used 14): no forecast attached = typical wind only.
    if (best.forecast.length > 0) return null;
    return d.toLocaleDateString(undefined, { month: "short" });
  })();
  // Trip straddles the forecast horizon: forecast days + typical days.
  const blendedWind = best.forecast.length > 0 && (best.typicalDays ?? 0) > 0;
  const coldTrip = isColdTrip(best);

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
                {coldTrip && (
                  <>
                    <span className="w-1 h-1 bg-outline-variant rounded-full" />
                    <span
                      title={`Typical daytime ${Math.round(best.tripAirTempC ?? 0)}°C — wetsuit or drysuit weather`}
                      className="cold-tag inline-flex items-center px-1.5 py-0.5 rounded-md bg-sky-400/10 border border-sky-300/40 text-xs font-semibold text-sky-300 leading-none"
                    >
                      Cold · {Math.round(best.tripAirTempC ?? 0)}°C
                    </span>
                  </>
                )}
                {blendedWind && (
                  <>
                    <span className="w-1 h-1 bg-outline-variant rounded-full" />
                    <span className="inline-flex items-center px-1.5 py-0.5 rounded-md bg-tertiary/15 border border-tertiary/40 text-xs font-semibold text-tertiary leading-none">
                      Forecast + typical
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

        <div className="deal-zones" data-deal-zones="">
          <DealZone
            href={spotHref}
            zone="wind-value"
            className={
              sortMode === "windValue"
                ? "bg-primary/10 border-primary/80 shadow-md"
                : "bg-surface-container-high/60 border-transparent hover:border-outline-variant/30 hover:bg-surface-container-high"
            }
            heading="Wind value"
            icons={<StarRating score={windValueStars} size="fluid" />}
            metric={
              <>
                <span className="deal-zone-metric-value deal-zone-metric-accent">
                  {windValueLabel}
                </span>
                <span className="deal-zone-metric-suffix">/ 5</span>
              </>
            }
            body={
              <span className="deal-zone-line">
                {realFare
                  ? "Wind + fare"
                  : searchingFare
                    ? "Checking fare"
                    : origin
                      ? "Wind only"
                      : "Fare pending"}
              </span>
            }
            cta="Go to spot"
            ctaShort="Spot"
          />

          <DealZone
            href={windHref}
            zone="wind"
            className={
              sortMode === "windOnly"
                ? "bg-primary/10 border-primary/80 shadow-md"
                : "bg-surface-container-high/60 border-transparent hover:border-outline-variant/30 hover:bg-surface-container-high"
            }
            heading="Wind"
            icons={<RidingTimeIcons pct={ridePct} />}
            metric={
              <span className="deal-zone-metric-value">{ridePctDisplay}%</span>
            }
            body={
              <span className="deal-zone-line">
                {best.avgWindSpeedKts > 0 || best.peakWindSpeedKts > 0
                  ? `avg ${Math.round(best.avgWindSpeedKts)}-${Math.round(best.peakWindSpeedKts)} kts`
                  : "avg kts: -"}
              </span>
            }
            cta="Check wind"
            ctaShort="Wind"
          />

          <DealZone
            href={zone3Href}
            zone="flight"
            className={`${
              sortMode === "bestPrice"
                ? "bg-tertiary/10 border-tertiary/80 shadow-md"
                : "bg-surface-container-high/60 border-transparent hover:border-outline-variant/30 hover:bg-surface-container-high"
            } ${price?.isDeal ? "!border-primary/80" : ""}`}
            heading="Flight"
            icons={<PriceValueIcons stars={flightValue} />}
            metric={
              origin ? (
                realFare ? (
                  <span className="deal-zone-metric-value">
                    {formatCurrencyAmount(priceAmount!, priceCurrency)}
                  </span>
                ) : searchingFare || loading ? (
                  <SearchingFare />
                ) : (
                  <span
                    className="deal-zone-metric-value text-on-surface-variant text-sm"
                    data-fare-none=""
                  >
                    {liveFareEmptyLabel({
                      noFare: liveNoFare,
                      unreliable: liveFareUnreliable,
                      rateLimited: liveFareRateLimited,
                    })}
                    {liveFareUnreliable && hiddenEstimate.amount != null ? (
                      <span className="block text-xs" data-fare-hidden-estimate="">
                        Usually ~
                        {formatCurrencyAmount(
                          Math.round(hiddenEstimate.amount),
                          hiddenEstimate.currency,
                        )}
                      </span>
                    ) : null}
                  </span>
                )
              ) : (
                <span className="deal-zone-metric-value">-</span>
              )
            }
            body={
              origin ? (
                <>
                  <span className="deal-zone-route" data-deal-route="">
                    <span className="deal-zone-city" data-deal-city="from">
                      {airportCityLabel(origin)}
                    </span>
                    <span className="deal-zone-route-sep" aria-hidden="true">
                      →
                    </span>
                    <span className="deal-zone-city" data-deal-city="to">
                      {airportCityLabel(commercialAirport)}
                    </span>
                  </span>
                  {dateRange ? (
                    <span className="deal-zone-line">{dateRange}</span>
                  ) : null}
                  {cardStopsLabel ? (
                    <span className="deal-zone-line">{cardStopsLabel}</span>
                  ) : null}
                  {noLiveFare ? (
                    <span className="deal-zone-note text-on-surface-variant">
                      Check flight for other dates and airlines.
                    </span>
                  ) : null}
                </>
              ) : (
                <span className="deal-zone-line">Add origin</span>
              )
            }
            cta={origin ? zone3Label : ""}
            ctaShort={origin ? "Flight" : ""}
          />
        </div>
        {price?.elsewhereFrom && (
          <p className="deal-zone-elsewhere">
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

function DealZone({
  href,
  zone,
  className,
  heading,
  icons,
  metric,
  body,
  cta,
  ctaShort,
}: {
  href: string;
  zone: "wind-value" | "wind" | "flight";
  className: string;
  heading: string;
  icons: ReactNode;
  metric: ReactNode;
  body: ReactNode;
  cta: string;
  ctaShort?: string;
}) {
  return (
    <Link
      href={href}
      data-deal-zone={zone}
      aria-label={cta || undefined}
      className={`deal-zone ${className}`}
    >
      <div className="deal-zone-heading" data-deal-zone-heading="">
        {heading}
      </div>
      <div className="deal-zone-icons" data-deal-zone-icons="">
        {icons}
      </div>
      <div className="deal-zone-metric" data-deal-zone-metric="">
        {metric}
      </div>
      <div className="deal-zone-body">{body}</div>
      <span className="deal-zone-cta" data-deal-zone-cta="">
        {cta ? <span className="deal-zone-cta-full">{cta}</span> : null}
        {ctaShort ? (
          <span className="deal-zone-cta-short" aria-hidden="true">
            {ctaShort}
          </span>
        ) : null}
        {cta ? (
          <span className="material-symbols-outlined deal-zone-cta-icon">
            arrow_forward
          </span>
        ) : null}
      </span>
    </Link>
  );
}

// ── Visual primitives (card-local, mirror SpotDealCard) ────────────────

function PriceValueIcons({ stars }: { stars: number | null }) {
  const base = "deal-glyph-row font-headline font-bold";
  if (stars == null) {
    return (
      <div className={base} aria-label="Flight value unknown">
        {Array.from({ length: 5 }).map((_, i) => (
          <span key={i} className="deal-glyph text-on-surface-variant/35">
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
    <div className={base} aria-label={`Flight value ${formatWindScoreDisplay(clamped)} of 5`}>
      {Array.from({ length: 5 }).map((_, i) => {
        if (i < full) {
          return (
            <span key={i} className="deal-glyph text-primary">
              $
            </span>
          );
        }
        if (i === full && hasHalf) {
          return (
            <span
              key={i}
              className="deal-glyph relative text-on-surface-variant/35"
            >
              $
              {/* clip-path, not w-1/2 + overflow-hidden: same half glyph,
                  but no scroll overflow for layout checks to trip on. */}
              <span className="absolute inset-0 text-primary [clip-path:inset(0_50%_0_0)]">
                $
              </span>
            </span>
          );
        }
        return (
          <span key={i} className="deal-glyph text-on-surface-variant/35">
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
      className="deal-glyph-row"
      aria-label={`${filled} of 5 wind tier`}
      role="img"
    >
      {Array.from({ length: 5 }).map((_, i) => (
        <span
          key={i}
          className={`material-symbols-outlined deal-glyph ${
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

