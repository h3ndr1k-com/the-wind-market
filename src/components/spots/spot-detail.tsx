"use client";

import { isSameSpot } from "@/lib/spot-aliases";
import Image from "next/image";
import Link from "next/link";
import dynamic from "next/dynamic";
import { Badge } from "@/components/ui/badge";
import { KiteSpot, KiteLocation, HourlyWind } from "@/types";
import { SPOT_DIRECTIONS } from "@/lib/spot-directions";
import { PhotoCreditLine } from "@/components/spots/PhotoCreditLine";
import { getSpotImageCredit } from "@/lib/spot-image-credits";
import { getSpotImage } from "@/lib/spot-images";
import { getSpotAboutTeaser } from "@/lib/spot-content";
import { ymdLocal } from "@/lib/utils";
import { historicalRidingSummary, selectPeriodHourly } from "@/lib/trip-wind-period";
import {
  FORECAST_INTERVALS,
  roseDayLabel,
  toForecastIntervals,
} from "@/lib/forecast-series";
import { TopNav } from "@/components/layout/top-nav";
import { BottomNav } from "@/components/layout/bottom-nav";
import { Footer } from "@/components/layout/footer";
import { useSportMode, type SportMode } from "@/components/providers/sport-mode-provider";
import {
  calculateWindValueScore,
  climatologyMeanKts,
  climatologyWindValueScore,
  groupForecastByDay,
  isDayKiteable,
  KITEABLE_MIN_PCT,
  summarizeSpotPageWind,
} from "@/lib/scoring";
import type { DayForecast } from "@/lib/scoring";
import { SpotMap } from "@/components/spots/spot-map";
import {
  buildBookingUrl,
  buildSkyscannerRouteUrl,
  buildSkyscannerSearchUrl,
} from "@/lib/booking-links";

// Below-the-fold heavy components — defer to keep initial hydration light.
// `ssr: false` keeps them out of the server-rendered HTML (saves bytes on the
// streamed response) and prevents the static fold from waiting on them. Users
// see the hero + wind summary immediately; charts/tables stream in as they
// scroll. Combined hydration cost trim: ~300-500ms on mobile.
const QuiverRecommendation = dynamic(
  () => import("@/components/spots/quiver-recommendation").then((m) => m.QuiverRecommendation),
  { ssr: false, loading: () => null },
);
const WindRose = dynamic(
  () => import("@/components/spots/wind-rose").then((m) => m.WindRose),
  { ssr: false, loading: () => null },
);
const ForecastTable = dynamic(
  () => import("@/components/spots/forecast-table").then((m) => m.ForecastTable),
  { ssr: false, loading: () => null },
);
const WindProfileChart = dynamic(
  () => import("@/components/spots/wind-profile-chart").then((m) => m.WindProfileChart),
  { ssr: false, loading: () => null },
);

const MONTH_NAMES_FULL = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

function shortDate(iso: string): string {
  return new Date(iso + "T00:00:00").toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
  });
}
import { SportToggle } from "@/components/ui/sport-toggle";
import { WindValueBlock } from "@/components/ui/wind-value-block";
import { Suspense, useEffect, useMemo, useState } from "react";
import { useOriginAirport } from "@/hooks/useOriginAirport";
import { useProfile } from "@/hooks/useProfile";
import { resolveRiderThreshold, riderSessionLabel } from "@/lib/rider-threshold";
import { useWindData } from "@/hooks/useWindData";
import { useFlightPrice } from "@/hooks/useFlightPrice";
import { FlightPriceChip } from "@/components/ui/flight-price-chip";
import { SpotAlertButton } from "@/components/ui/spot-alert-button";
import { HotelBookingButtons } from "@/components/affiliate/hotel-booking-buttons";
import { useSearchParams } from "next/navigation";
import { regionForCountry } from "@/lib/regions";
import { formatTransferLabel, relatedSpots } from "@/lib/destinations";
import { RidersHereSoon } from "@/components/community/riders-here-soon";
import { AddTripButton } from "@/components/community/add-trip-button";
import { SpotReviews } from "@/components/community/spot-reviews";
import { spotPlaceLabel } from "@/lib/spot-label";
import { notModelledNote } from "@/lib/climatology-coverage";

// "12.04°N" / "68.26°W" — short, signed-axis-letter form so the
// coordinate line under the spot name reads naturally for non-engineers.
function formatCoord(value: number, axis: "lat" | "lon"): string {
  const dir =
    axis === "lat" ? (value >= 0 ? "N" : "S") : (value >= 0 ? "E" : "W");
  return `${Math.abs(value).toFixed(2)}°${dir}`;
}

const MONTH_NAMES_SHORT = [
  "Jan", "Feb", "Mar", "Apr", "May", "Jun",
  "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
];

// Derive the set of "best" months from kiteable hours/day. Threshold is
// max(4 absolute, 75% of peak) — absolute floor catches genuinely low-wind
// spots, relative floor catches the seasonal trough at high-wind spots
// (Cozumel peaks at 9.3h with an Aug-Sep dip to 6.0; without the relative
// gate the label would claim year-round wind).
function deriveBestMonthsFromClimatology(hoursByMonth: number[]): number[] {
  const peak = Math.max(...hoursByMonth);
  if (peak <= 0) return [];
  const threshold = Math.max(4, peak * 0.75);
  const months: number[] = [];
  for (let i = 0; i < hoursByMonth.length; i++) {
    if (hoursByMonth[i] >= threshold) months.push(i + 1);
  }
  return months;
}

// Render 1-indexed months as range groups so gaps are visible. Example:
// [1,2,3,4,5,6,7,10,11,12] → "Jan - Jul, Oct - Dec" rather than "Jan - Dec".
function formatMonthRanges(months: number[]): string {
  if (months.length === 0) return "Year-round";
  if (months.length === 12) return "Year-round";
  const sorted = [...months].sort((a, b) => a - b);
  const ranges: [number, number][] = [];
  let start = sorted[0];
  let prev = sorted[0];
  for (let i = 1; i < sorted.length; i++) {
    if (sorted[i] === prev + 1) {
      prev = sorted[i];
    } else {
      ranges.push([start, prev]);
      start = sorted[i];
      prev = sorted[i];
    }
  }
  ranges.push([start, prev]);
  const short = (m: number) => MONTH_NAMES_SHORT[m - 1];
  return ranges
    .map(([a, b]) => (a === b ? short(a) : `${short(a)} - ${short(b)}`))
    .join(", ");
}

function getBestSeasonLabel(spot: KiteSpot): string {
  // Prefer kiteableHoursByMonth (the chart's source) over the spot.bestMonths
  // field — single source of truth means the top-card label and the Wind by
  // Month chart cannot drift apart. Falls back to the curated field only
  // when climatology is missing.
  const sourceMonths =
    spot.kiteableHoursByMonth && spot.kiteableHoursByMonth.length === 12
      ? deriveBestMonthsFromClimatology(spot.kiteableHoursByMonth)
      : [...spot.bestMonths];
  return formatMonthRanges(sourceMonths);
}

// Used when price is unavailable but origin + dates are known (UI-06)
function buildSpotSkyscannerUrl(
  origin: string,
  destination: string,
  depart: string | null,
  returnDate: string | null
): string {
  if (!depart) return buildSkyscannerRouteUrl(origin, destination);
  return buildBookingUrl({
    origin,
    destination,
    depart,
    returnDate,
  });
}

interface SpotDetailProps {
  spot: KiteSpot;
  hourly: HourlyWind[];
  location?: KiteLocation | null;
  /** Link to a full spot guide (blog or guides). Passed from the server page
   *  so MDX manifests stay out of the client bundle. */
  aboutGuideHref?: string | null;
}

// ---- FlightsUI sub-component ------------------------------------------------
// Isolated so that useSearchParams + useOriginAirport can be wrapped in Suspense,
// which is required when generateStaticParams is used in the parent page.
interface FlightsUIProps {
  spot: KiteSpot;
  kiteableHours: number;
}

// One-line trip plan shown next to FlightPriceChip on the spot detail page
// when this spot is reached via a transfer leg (e.g. Bequia is "Fly to BGI,
// 1h ferry"). Sits as a sibling of FlightPriceChip in the same flex-wrap row;
// becomes a full-width line on mobile (basis-full) so it doesn't crowd the
// chip. Hidden entirely when spot.transfer is undefined — every direct spot
// renders the page exactly as before.
function TripLine({ spot }: { spot: KiteSpot }) {
  if (!spot.transfer) return null;
  const t = spot.transfer;
  const label = formatTransferLabel(t).replace(/^\+/, ""); // strip leading "+" for readable prose
  const destinationName = spot.closestCity ?? spot.name;
  const cost = t.approxCostUsd != null ? ` · ~$${t.approxCostUsd}` : "";
  return (
    <div className="basis-full sm:basis-auto flex items-center gap-2 text-sm text-on-surface-variant border-l border-outline-variant/30 pl-3 leading-tight">
      <span className="material-symbols-outlined text-base text-primary/70">route</span>
      <span>
        Fly to <span className="font-semibold text-on-surface">{t.fromAirport}</span>
        {" → "}
        <span className="font-semibold text-on-surface">{label}</span>
        {" to "}
        {destinationName}
        <span className="text-on-surface-variant/70">{cost}</span>
      </span>
    </div>
  );
}

function FlightsUIContent({ spot, kiteableHours }: FlightsUIProps) {
  const { origin } = useOriginAirport();
  const searchParams = useSearchParams();
  const departStr = searchParams.get("depart") ?? null;
  const returnStr  = searchParams.get("return")  ?? null;

  // Fallback trip window for the alert button when the user lands on a spot
  // page without explicit dates: a week starting 30 days from now. Alerts
  // mostly trigger off price/wind thresholds; the date range just bounds
  // which flights the cron checks against.
  const fallbackDepart = (() => {
    const d = new Date();
    d.setDate(d.getDate() + 30);
    return ymdLocal(d);
  })();
  const fallbackReturn = (() => {
    const d = new Date();
    d.setDate(d.getDate() + 37);
    return ymdLocal(d);
  })();
  const alertDepart = departStr ?? fallbackDepart;
  const alertReturn = returnStr ?? fallbackReturn;

  // Opening a destination is a commitment signal: check the exact window live.
  // Discovery cards stay cache-first; this surface intentionally re-quotes.
  const priceDepart = departStr ?? fallbackDepart;
  const priceReturn = returnStr ?? fallbackReturn;
  const dest = spot.nearestAirport;
  const {
    price: livePrice,
    loading: flightLoading,
    unavailableDeepLink,
  } = useFlightPrice({
    origin: origin || null,
    destination: dest,
    depart: priceDepart,
    returnDate: priceReturn,
    live: true,
  });
  const hasPrice = !!livePrice;

  // RANK-04: price per kiteable hour — guard against zero kiteable hours
  const pricePerKiteableHour: string | null = (() => {
    if (!hasPrice || kiteableHours === 0) return null;
    const total = parseFloat(livePrice!.amount);
    if (total <= 0) return null;
    const perHour = total / kiteableHours;
    return `${livePrice!.currency} ${Math.round(perHour)}`;
  })();

  return (
    <div className="w-full">
      {origin ? (
        <div className="flex flex-col gap-4">
          <div className="flex items-center gap-2">
            <span className="material-symbols-outlined text-primary">flight_takeoff</span>
            <h3 className="font-headline text-lg font-bold uppercase tracking-widest text-on-surface-variant">
              Flights from {origin}
            </h3>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <FlightPriceChip
              status={flightLoading ? "loading" : hasPrice ? "price" : "unavailable"}
              price={livePrice}
              unavailableDeepLink={
                unavailableDeepLink ??
                buildSpotSkyscannerUrl(origin, dest, priceDepart, priceReturn)
              }
              size="md"
            />
            {flightLoading && (
              <span className="text-sm text-on-surface-variant" aria-live="polite">
                Checking latest fare…
              </span>
            )}
            {pricePerKiteableHour && (
              <span className="text-sm text-on-surface-variant border-l border-outline-variant/30 pl-3">
                <span className="font-semibold text-on-surface">{pricePerKiteableHour}</span>/kiteable hr
              </span>
            )}
            <TripLine spot={spot} />
          </div>

          <a
            href={
              (hasPrice && livePrice!.deepLinkUrl) ||
              buildSpotSkyscannerUrl(origin, dest, priceDepart, priceReturn)
            }
            target="_blank"
            rel="noopener noreferrer"
            className="w-full inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-primary text-on-primary font-bold text-sm uppercase tracking-wider hover:opacity-90 transition-opacity"
          >
            <span className="material-symbols-outlined text-sm">open_in_new</span>
            Book Skyscanner
          </a>
        </div>
      ) : (
        <a
          href={buildSkyscannerSearchUrl(spot.nearestAirport)}
          target="_blank"
          rel="noopener noreferrer"
          className="w-full h-14 bg-gradient-to-r from-primary to-primary-container rounded-xl flex items-center justify-center gap-3 shadow-sm hover:shadow-md active:scale-[0.98] transition-all group"
        >
          <span className="font-headline font-bold text-on-primary uppercase tracking-tighter">
            Book Flights
          </span>
          <span className="material-symbols-outlined text-on-primary group-hover:translate-x-1 transition-transform">
            arrow_forward
          </span>
        </a>
      )}

      {/* Where to stay — Booking.com deep-link, shown at ALL times. `compact`
          tightens the spacing so the flight CTA above and this hotel CTA read
          as one "book your trip" group rather than two separate sections. */}
      <HotelBookingButtons
        searchQuery={`${spot.closestCity || spot.name}, ${spot.country}`}
        departStr={departStr}
        returnStr={returnStr}
        compact
      />

      {/* Alert me — secondary, demoted below the booking CTAs so it doesn't
          compete with "book it now". Only meaningful with an origin (alerts
          watch a route's price). */}
      {origin && (
        <div className="mt-4 flex justify-center">
          <SpotAlertButton
            spotId={spot.id}
            origin={origin}
            destination={spot.nearestAirport}
            departDate={alertDepart}
            returnDate={alertReturn}
            defaultPriceUsd={hasPrice ? livePrice!.amountUsd ?? (livePrice!.currency === "USD" ? parseFloat(livePrice!.amount) : null) : null}
            size="sm"
          />
        </div>
      )}
    </div>
  );
}

// Fallback shown while FlightsUIContent is resolving (Suspense boundary)
function FlightsUIFallback({ spot }: { spot: KiteSpot }) {
  return (
    <div className="w-full">
      <a
        href={buildSkyscannerSearchUrl(spot.nearestAirport)}
        target="_blank"
        rel="noopener noreferrer"
        className="w-full h-14 bg-gradient-to-r from-primary to-primary-container rounded-xl flex items-center justify-center gap-3 shadow-sm hover:shadow-md active:scale-[0.98] transition-all group"
      >
        <span className="font-headline font-bold text-on-primary uppercase tracking-tighter">
          Book Flights
        </span>
        <span className="material-symbols-outlined text-on-primary group-hover:translate-x-1 transition-transform">
          arrow_forward
        </span>
      </a>
      {/* Booking.com shown during the Suspense fallback too, so the hotel
          button never flashes out while the priced view resolves. */}
      <HotelBookingButtons
        searchQuery={`${spot.closestCity || spot.name}, ${spot.country}`}
        compact
      />
    </div>
  );
}

// ---- FlightsUI: Suspense wrapper ---------------------------------------------
function FlightsUI({ spot, kiteableHours }: FlightsUIProps) {
  return (
    <Suspense fallback={<FlightsUIFallback spot={spot} />}>
      <FlightsUIContent spot={spot} kiteableHours={kiteableHours} />
    </Suspense>
  );
}

// ---- WindValueForSpot -------------------------------------------------------
// Uses the same rider threshold as /deals; URL parameters carry flight price
// and the selected deal rating through the Suspense boundary.
interface WindValueForSpotProps {
  spot: KiteSpot;
  days: DayForecast[];
  avgWindKts: number;
  rideableHoursPct: number;
  minWindKts: number;
  historicalMonthIdx?: number | null;
}

function WindValueForSpotContent({
  spot,
  days,
  avgWindKts,
  rideableHoursPct,
  minWindKts,
  historicalMonthIdx,
}: WindValueForSpotProps) {
  const searchParams = useSearchParams();
  // `price` is forwarded from /deals so this tile blends wind quality with
  // flight value (same formula the deal card uses) — without it the score
  // would be wind-quality-only and the two pages would disagree.
  const priceParam = searchParams.get("price");
  const estimatedFlightCost =
    priceParam && Number.isFinite(Number(priceParam)) && Number(priceParam) > 0
      ? Number(priceParam)
      : null;

  const { score, kiteable, total, kiteableDaysPct } = useMemo(() => {
    const k = days.filter((d) => isDayKiteable(d, minWindKts)).length;
    const t = days.length;
    const pct = t > 0 ? (k / t) * 100 : 0;
    return {
      score: calculateWindValueScore({
        avgWindKts,
        rideableHoursPct,
        estimatedFlightCost,
        kiteableDaysPct: pct,
      }),
      kiteable: k,
      total: t,
      kiteableDaysPct: pct,
    };
  }, [days, avgWindKts, rideableHoursPct, minWindKts, estimatedFlightCost]);

  // Deal cards pass their canonical, already-rounded value. Use it verbatim:
  // the detail page summarizes a different slice of forecast data and must not
  // silently turn a clicked 4.7 into a newly-computed 3.1.
  const sharedWindValueParam = searchParams.get("wind_value");
  const sharedWindValue = sharedWindValueParam == null
    ? null
    : Math.max(0, Math.min(5, Number(sharedWindValueParam)));
  if (sharedWindValue != null && Number.isFinite(sharedWindValue)) {
    return (
      <WindValueBlock
        score={{ ...score, stars: sharedWindValue }}
        variant="full"
        showBreakdown={false}
      />
    );
  }

  // Climatology mode: when the chosen trip is entirely beyond the ~14-day live
  // forecast, rate this spot on the TARGET MONTH's climatology. Otherwise the
  // tile reports "0 of 14 days kiteable" for the next two weeks and flatly
  // contradicts the rating that ranked the spot for, e.g., October — the exact
  // confusion a beta tester hit.
  const departStr = searchParams.get("depart");
  const lastForecastDate = days.length ? days[days.length - 1].date : null;
  const beyondForecast =
    !!departStr && !!lastForecastDate && departStr > lastForecastDate;
  const climMonthIdx = historicalMonthIdx ?? (
    beyondForecast && departStr
      ? new Date(departStr + "T12:00:00").getMonth()
      : null
  );
  if (
    climMonthIdx != null &&
    spot.kiteableHoursByMonth &&
    spot.kiteableHoursByMonth.length === 12
  ) {
    const hoursPerDay = spot.kiteableHoursByMonth[climMonthIdx];
    // Same function the homepage trending snapshot uses, so the two agree.
    const climScore =
      climatologyWindValueScore(spot, climMonthIdx, estimatedFlightCost) ??
      calculateWindValueScore({
        avgWindKts: 0,
        rideableHoursPct: 0,
        estimatedFlightCost,
        kiteableDaysPct: 0,
      });
    return (
      <div className="flex flex-col gap-2 h-full">
        <WindValueBlock score={climScore} variant="full" showBreakdown={false} />
        <p className="text-[10px] text-on-surface-variant leading-snug">
          Typical for {MONTH_NAMES_FULL[climMonthIdx]} — {hoursPerDay.toFixed(1)}{" "}
          kiteable hrs/day (5-yr avg). The live forecast only reaches ~14 days out.
        </p>
      </div>
    );
  }

  // Trigger the honest "not enough wind" message whenever the spot falls below
  // the 1-star floor — same threshold /deals uses to hide spots. Shows either
  // "No days ≥ X kts" (zero kiteable) or "Only N of M days ≥ X kts" (1–4 days
  // of 14, i.e. below the 5-day minimum viable trip).
  if (total > 0 && kiteableDaysPct < KITEABLE_MIN_PCT) {
    return (
      <div className="bg-surface-container px-4 py-3 md:px-5 rounded-xl border-2 border-white/20 flex flex-col gap-1.5 h-full justify-center shadow-sm">
        <span className="text-[10px] uppercase tracking-widest font-bold text-on-surface-variant">
          Wind Value
        </span>
        <p className="text-sm md:text-base text-on-surface leading-tight">
          {kiteable === 0 ? (
            <>
              No days ≥ <span className="font-semibold">{minWindKts} kts</span>{" "}
              in the next {total}-day forecast.
            </>
          ) : (
            <>
              Only <span className="font-semibold">{kiteable} of {total} days</span>{" "}
              ≥ {minWindKts} kts — below the 5-day minimum for a trip.
            </>
          )}
        </p>
        <p className="text-[10px] text-on-surface-variant">
          Try a lower minimum wind, or check back as the forecast updates.
        </p>
      </div>
    );
  }

  return <WindValueBlock score={score} variant="full" showBreakdown={false} />;
}

function WindValueForSpot(props: WindValueForSpotProps) {
  // Fallback while useSearchParams resolves: render the legacy avg-speed score
  // so there's no empty hole on first paint.
  const fallbackScore = calculateWindValueScore({
    avgWindKts: props.avgWindKts,
    rideableHoursPct: props.rideableHoursPct,
    estimatedFlightCost: null,
  });
  return (
    <Suspense
      fallback={
        <WindValueBlock score={fallbackScore} variant="full" showBreakdown={false} />
      }
    >
      <WindValueForSpotContent {...props} />
    </Suspense>
  );
}

// ---- QuiverForPeriod --------------------------------------------------------
// Reads the user's chosen booking window from the URL (`depart`, `return`)
// and feeds the matching slice of `hourly` into QuiverRecommendation, so
// the Wind Distribution bar reflects the days the user is actually planning.
// Wrapped in Suspense because useSearchParams requires it under
// generateStaticParams.
function QuiverForPeriodContent({ hourly, spot }: { hourly: HourlyWind[]; spot: KiteSpot }) {
  const searchParams = useSearchParams();
  const departStr = searchParams.get("depart");
  const returnStr = searchParams.get("return");

  const { periodHourly, periodLabel, historicalMonthIdx: climMonthIdx } = useMemo(
    () => selectPeriodHourly(hourly, departStr, returnStr),
    [hourly, departStr, returnStr],
  );

  // Trip beyond the live window: the period slice is empty, so the quiver and
  // wind distribution would read zero for a spot that's actually reliably windy
  // that month. Feed a synthesized climatology day for the target month instead
  // so both reflect the typical conditions the spot was ranked on.
  const climHourly =
    climMonthIdx != null ? synthClimatologyDaytime(spot, climMonthIdx) : null;
  if (climHourly && climMonthIdx != null) {
    return (
      <QuiverRecommendation
        hourly={hourly}
        spotId={spot.id}
        historicalHoursPerDay={spot.kiteableHoursByMonth?.[climMonthIdx]}
        periodHourly={climHourly}
        periodLabel={`${MONTH_NAMES_FULL[climMonthIdx]} · typical`}
        hoursNoun="typical"
      />
    );
  }

  return (
    <QuiverRecommendation
      hourly={hourly}
      spotId={spot.id}
      periodHourly={periodHourly}
      periodLabel={periodLabel}
    />
  );
}

function QuiverForPeriod({ hourly, spot }: { hourly: HourlyWind[]; spot: KiteSpot }) {
  return (
    <Suspense fallback={<QuiverRecommendation hourly={hourly} spotId={spot.id} />}>
      <QuiverForPeriodContent hourly={hourly} spot={spot} />
    </Suspense>
  );
}

function tripBeyondForecast(
  hourly: HourlyWind[],
  departStr: string | null,
  returnStr: string | null,
): boolean {
  return selectPeriodHourly(hourly, departStr, returnStr).historicalMonthIdx != null;
}

// ---- Beyond-forecast climatology estimate -----------------------------------
// 08:00–18:00 inclusive = 11 daytime hours; matches the daytime filters used by
// QuiverRecommendation (buildKiteCoverage / distributeByBracket).
const ESTIMATE_DAYTIME_HOURS = 11;

// Representative planing wind for the kiteable hours when only kiteable-hours
// climatology is known. meanWindKtsByMonth covers ~77 of 416 spots;
// kiteableHoursByMonth covers all of them — so the estimate must work off the
// latter, treating mean wind as a bonus when present. Kiteable hours are ≥12 kt
// by definition, so this sits comfortably above that floor.
const TYPICAL_KITEABLE_KTS = 18;

// Synthesize a representative daytime forecast for a target month from the
// spot's climatology, so the quiver + wind distribution reflect TYPICAL
// conditions instead of the empty (zero) live-forecast slice a far-future trip
// produces. Model: the month's kiteable hours (kiteableHoursByMonth) blow at
// the month's mean wind — or TYPICAL_KITEABLE_KTS when the mean isn't logged —
// and the remaining daytime hours sit at a sub-rideable light wind, so the
// distribution reads honestly (e.g. "~70% windy") rather than a solid 100% bar.
// Returns null only when the spot has neither climatology array.
function synthClimatologyDaytime(spot: KiteSpot, monthIdx: number): HourlyWind[] | null {
  const meanKts = spot.meanWindKtsByMonth?.[monthIdx];
  const kiteableHrs = spot.kiteableHoursByMonth?.[monthIdx];
  const haveMean = meanKts != null && Number.isFinite(meanKts);
  const haveKiteable = kiteableHrs != null && Number.isFinite(kiteableHrs);
  if (!haveMean && !haveKiteable) return null;

  const windyCount = haveKiteable
    ? Math.max(0, Math.min(ESTIMATE_DAYTIME_HOURS, Math.round(kiteableHrs!)))
    : ESTIMATE_DAYTIME_HOURS;
  // Wind during the kiteable hours: month mean where known, else a typical
  // planing speed. When the spot logs kiteable hours, those hours are ≥12 kt by
  // definition — floor the windy hours there so the synth stays consistent.
  let windyKts = haveMean ? meanKts! : TYPICAL_KITEABLE_KTS;
  if (windyCount > 0) windyKts = Math.max(windyKts, 12);
  const LIGHT_KTS = 8;
  const mm = String(monthIdx + 1).padStart(2, "0");
  return Array.from({ length: ESTIMATE_DAYTIME_HOURS }, (_, i) => {
    const kts = i < windyCount ? windyKts : LIGHT_KTS;
    return {
      time: `2000-${mm}-15T${String(8 + i).padStart(2, "0")}:00`,
      windSpeedKts: kts,
      windDirectionDeg: 0,
      gustSpeedKts: Math.round(kts * 1.2),
    };
  });
}

// 3-hour intervals the forecast table renders (shared so the estimate's
// synthetic series lands in the same columns).
const ESTIMATE_INTERVALS: readonly number[] = FORECAST_INTERVALS;
// Sea-breeze diurnal shape (lighter mornings, mid-afternoon peak), averaging
// ~1.0 so the estimate looks like a real forecast instead of a flat block.
const ESTIMATE_DIURNAL = [0.8, 0.74, 0.82, 0.96, 1.12, 1.2, 1.06, 0.9];

// 8-point compass → degrees, for turning a spot's usable wind directions into
// a representative heading for the estimate's direction arrows.
const COMPASS_DEG: Record<string, number> = {
  N: 0, NE: 45, E: 90, SE: 135, S: 180, SW: 225, W: 270, NW: 315,
};

// Representative wind heading (degrees) for the estimate: circular mean of the
// spot's usable wind directions, falling back to the shore normal, then E.
function prevailingWindDeg(spotId: string): number {
  const d = SPOT_DIRECTIONS[spotId];
  if (!d) return 90;
  let x = 0;
  let y = 0;
  for (const c of d.usableDirections) {
    const deg = COMPASS_DEG[c];
    if (deg == null) continue;
    const r = (deg * Math.PI) / 180;
    x += Math.cos(r);
    y += Math.sin(r);
  }
  if (x === 0 && y === 0) return d.shoreNormalDeg ?? 90;
  return (Math.round((Math.atan2(y, x) * 180) / Math.PI) + 360) % 360;
}

// Build a forecast-shaped series from monthly climatology so a beyond-window
// trip renders in the SAME table as the live 14-day forecast — just flagged as
// an estimate. Spans the trip dates (min 5 days for a readable graph, cap 14),
// each day following the typical diurnal curve around the month's mean.
function synthClimatologyForecast(
  spot: KiteSpot,
  monthIdx: number,
  departStr: string,
  returnStr: string | null,
): HourlyWind[] {
  const base = climatologyMeanKts(spot, monthIdx);
  if (base == null) return [];
  const prevailing = prevailingWindDeg(spot.id);
  const start = new Date(departStr + "T12:00:00Z");
  const end = returnStr ? new Date(returnStr + "T12:00:00Z") : start;
  const tripDays = Math.round((end.getTime() - start.getTime()) / 86_400_000) + 1;
  const span = Math.min(14, Math.max(5, Number.isFinite(tripDays) ? tripDays : 7));
  const out: HourlyWind[] = [];
  const d = new Date(start);
  for (let day = 0; day < span; day++) {
    const date = d.toISOString().slice(0, 10);
    for (let i = 0; i < ESTIMATE_INTERVALS.length; i++) {
      const kts = Math.max(0, Math.round(base * ESTIMATE_DIURNAL[i]));
      // Wind from the spot's prevailing heading, with a small deterministic
      // wobble so the arrows look natural rather than perfectly uniform.
      const dirDeg = (prevailing + Math.round(12 * Math.sin((day * 8 + i) * 1.3)) + 360) % 360;
      out.push({
        time: `${date}T${String(ESTIMATE_INTERVALS[i]).padStart(2, "0")}:00`,
        windSpeedKts: kts,
        windDirectionDeg: dirDeg,
        gustSpeedKts: Math.round(kts * 1.25),
      });
    }
    d.setUTCDate(d.getUTCDate() + 1);
  }
  return out;
}

// Live 14-Day Forecast table when the trip is in range (or no dates chosen).
// When the trip is entirely beyond the live window, render the SAME table shape
// from climatology — captioned as an estimate — so a far-future trip reads as a
// forecast, not "0 wind". The estimate is computed once in the page component
// and shared with the wind rose so both describe the same series.
type ClimatologyEstimate = { series: HourlyWind[]; monthIdx: number } | null;

function ForecastOrEstimate({
  spot,
  hourly,
  sportMode,
  estimate,
}: {
  spot: KiteSpot;
  hourly: HourlyWind[];
  sportMode: SportMode;
  estimate: ClimatologyEstimate;
}) {
  if (!estimate) {
    return (
      <section>
        <div className="flex items-center gap-3 mb-4">
          <span className="material-symbols-outlined text-primary">calendar_today</span>
          <h3 className="font-headline text-2xl font-bold uppercase tracking-tight">
            14-Day Forecast
          </h3>
        </div>
        <ForecastTable hourly={hourly} sportMode={sportMode} />
      </section>
    );
  }

  const { series, monthIdx } = estimate;
  const avgKts = Math.round(
    series.reduce((sum, h) => sum + h.windSpeedKts, 0) / series.length,
  );
  return (
    <section>
      <div className="flex items-center gap-3 mb-2">
        <span className="material-symbols-outlined text-primary">calendar_today</span>
        <h3 className="font-headline text-2xl font-bold uppercase tracking-tight">
          Estimated Forecast
        </h3>
      </div>
      <p className="text-sm text-on-surface-variant mb-4 leading-relaxed">
        Your trip is beyond our 14-day forecast, so this is{" "}
        <span className="font-semibold text-on-surface">{spot.name}</span>&apos;s estimated
        wind history for{" "}
        <span className="font-semibold text-on-surface">{MONTH_NAMES_FULL[monthIdx]}</span> —
        averaging <span className="font-semibold text-on-surface">{avgKts} kts</span>. The live
        daily forecast appears here once your trip is within ~14 days.
      </p>
      <ForecastTable hourly={series} sportMode={sportMode} hideEnvRows />
    </section>
  );
}

// ---- BestSeasonTile ---------------------------------------------------------
// Tile in the spot-overview row showing three pieces of trip context:
//   [ riding-time % for chosen period ]   [ chosen period ]   [ Best season ]
// % is live (updates with depart/return), period text mirrors the URL,
// season range is the historical climatology window from the spot's
// bestMonths array. Wrapped in Suspense for useSearchParams.
interface BestSeasonTileProps {
  spot: KiteSpot;
  hourly: HourlyWind[];
}

function BestSeasonTileContent({ spot, hourly }: BestSeasonTileProps) {
  const searchParams = useSearchParams();
  const departStr = searchParams.get("depart");
  const returnStr = searchParams.get("return");

  const { periodLabel } = useMemo(
    () => selectPeriodHourly(hourly, departStr, returnStr),
    [hourly, departStr, returnStr],
  );

  // Trip Date tile shows the user's ACTUAL chosen dates — even when they're
  // beyond the forecast (climatology trips). selectPeriodHourly's label is
  // forecast-slice-oriented ("Next 14 Days") and would mislabel, e.g., an Oct trip.
  const periodText = departStr
    ? returnStr && returnStr !== departStr
      ? `${shortDate(departStr)} – ${shortDate(returnStr)}`
      : shortDate(departStr)
    : periodLabel ?? "Next 14 Days";
  const seasonText = getBestSeasonLabel(spot);

  // Returns a Fragment so Best Season + Trip Date become two sibling grid
  // cells in the parent's 4-col layout — keeps spacing even with the other
  // top-card items rather than cramming both into one column.
  return (
    <>
      <div className="flex flex-col gap-1.5">
        <span className="text-[10px] uppercase tracking-widest font-bold text-on-surface-variant">
          Best Season
        </span>
        <div className="flex flex-wrap gap-1.5">
          <span className="px-2 py-1 rounded-md text-[10px] font-bold uppercase tracking-widest bg-surface-dim text-on-surface whitespace-nowrap">
            {seasonText}
          </span>
        </div>
      </div>
      <div className="flex flex-col gap-1.5">
        <span className="text-[10px] uppercase tracking-widest font-bold text-on-surface-variant">
          Trip Date
        </span>
        <div className="flex flex-wrap gap-1.5">
          <span className="px-2 py-1 rounded-md text-[10px] font-bold uppercase tracking-widest bg-surface-dim text-on-surface whitespace-nowrap">
            {periodText}
          </span>
        </div>
      </div>
    </>
  );
}

function BestSeasonTile({ spot, hourly }: BestSeasonTileProps) {
  const fallback = (
    <>
      <div className="flex flex-col gap-1.5">
        <span className="text-[10px] uppercase tracking-widest font-bold text-on-surface-variant">
          Best Season
        </span>
        <div className="flex flex-wrap gap-1.5">
          <span className="px-2 py-1 rounded-md text-[10px] font-bold uppercase tracking-widest bg-surface-dim text-on-surface whitespace-nowrap">
            {getBestSeasonLabel(spot)}
          </span>
        </div>
      </div>
      <div className="flex flex-col gap-1.5">
        <span className="text-[10px] uppercase tracking-widest font-bold text-on-surface-variant">
          Trip Date
        </span>
        <div className="flex flex-wrap gap-1.5">
          <span className="px-2 py-1 rounded-md text-[10px] font-bold uppercase tracking-widest bg-surface-dim text-on-surface whitespace-nowrap">
            Next 14 Days
          </span>
        </div>
      </div>
    </>
  );
  return (
    <Suspense fallback={fallback}>
      <BestSeasonTileContent spot={spot} hourly={hourly} />
    </Suspense>
  );
}

// ---- MonthPanel -------------------------------------------------------------
// Renders the Wind by Month chart, retitled to the ?month=X in the URL when
// present. Suspense-wrapped because useSearchParams bails the page out of
// static rendering otherwise.
interface MonthPanelProps {
  spot: KiteSpot;
}

function MonthPanelContent({ spot }: MonthPanelProps) {
  const searchParams = useSearchParams();

  const monthParam = searchParams.get("month");
  const monthIdx = (() => {
    if (monthParam == null) return null;
    const n = Number(monthParam);
    return Number.isInteger(n) && n >= 0 && n <= 11 ? n : null;
  })();

  if (!spot.kiteableHoursByMonth) return null;

  return (
    <>
      <section>
        <div className="flex items-center gap-3 mb-4">
          <span className="material-symbols-outlined text-primary">insights</span>
          <h3 className="font-headline text-2xl font-bold uppercase tracking-tight">
            {monthIdx != null
              ? `When to go in ${MONTH_NAMES_FULL[monthIdx]}`
              : "Wind by Month"}
          </h3>
        </div>
        <WindProfileChart
          kiteableHoursByMonth={spot.kiteableHoursByMonth}
          meanWindKtsByMonth={spot.meanWindKtsByMonth}
          note={notModelledNote(spot.id)}
          currentMonthIdx={new Date().getMonth()}
          searchMonthIdx={monthIdx}
        />
      </section>

    </>
  );
}

function MonthPanel({ spot }: MonthPanelProps) {
  if (!spot.kiteableHoursByMonth) return null;
  // Fallback while useSearchParams resolves: chart-only with current month
  // highlight. Matches the Phase 1 behavior so the static prerender is stable.
  const fallback = (
    <section>
      <div className="flex items-center gap-3 mb-4">
        <span className="material-symbols-outlined text-primary">insights</span>
        <h3 className="font-headline text-2xl font-bold uppercase tracking-tight">
          Wind by Month
        </h3>
      </div>
      <WindProfileChart
        kiteableHoursByMonth={spot.kiteableHoursByMonth}
        meanWindKtsByMonth={spot.meanWindKtsByMonth}
          note={notModelledNote(spot.id)}
        currentMonthIdx={new Date().getMonth()}
      />
    </section>
  );
  return (
    <Suspense fallback={fallback}>
      <MonthPanelContent spot={spot} />
    </Suspense>
  );
}

// ---- SpotDetail main component ----------------------------------------------
export function SpotDetail({
  spot,
  hourly: serverHourly,
  location,
  aboutGuideHref,
}: SpotDetailProps) {
  useEffect(() => {
    window.scrollTo(0, 0);
  }, []);

  // Pages render from the prewarmed wind cache only (no live fetch at SSG/ISR
  // time). On a cold-cache render `serverHourly` is empty — hydrate it
  // client-side via /api/wind so a stale-cache page still fills in.
  const { forecasts: clientForecasts } = useWindData(
    serverHourly.length === 0 ? [spot.id] : [],
  );
  const hourly = useMemo(
    () => (serverHourly.length > 0 ? serverHourly : clientForecasts?.get(spot.id) ?? []),
    [serverHourly, clientForecasts, spot.id],
  );

  const { sportMode } = useSportMode();
  const { profile, setProfile, mounted: profileMounted, user } = useProfile();
  const riderThreshold = useMemo(
    () => resolveRiderThreshold(sportMode, user ? profile : null),
    [sportMode, user, profile],
  );
  const rideableThreshold = riderThreshold.lightWindMinKts;
  const days = useMemo(
    () => groupForecastByDay(hourly, sportMode, spot.id, rideableThreshold),
    [hourly, sportMode, spot.id, rideableThreshold],
  );

  const related = useMemo(() => relatedSpots(spot), [spot]);
  const aboutTeaser = getSpotAboutTeaser(spot.id, spot.description);

  const [roseDayIndex, setRoseDayIndex] = useState<number>(-1);

  // Heart toggle: add/remove this spot from profile.favoriteSpots. Keyed by
  // spotId so re-favoriting the same spot doesn't create duplicates and we
  // can match cleanly on the favorites journal.
  const isFavorited = profile.favoriteSpots.some((f) => isSameSpot(f.spotId, spot.id));
  const toggleFavorite = () => {
    if (!profileMounted) return;
    if (isFavorited) {
      setProfile((prev) => ({
        ...prev,
        favoriteSpots: prev.favoriteSpots.filter((f) => !isSameSpot(f.spotId, spot.id)),
      }));
    } else {
      setProfile((prev) => ({
        ...prev,
        favoriteSpots: [
          ...prev.favoriteSpots,
          {
            city: location?.name ?? spot.name,
            country: spot.country,
            spotId: spot.id,
            rating: 5,
            note: "",
            visitedAt: new Date().toISOString().slice(0, 10),
          },
        ],
      }));
    }
  };

  const summarySearchParams = useSearchParams();
  const summaryDepart = summarySearchParams.get("depart");
  const summaryReturn = summarySearchParams.get("return");
  const tripPeriod = useMemo(
    () => selectPeriodHourly(hourly, summaryDepart, summaryReturn),
    [hourly, summaryDepart, summaryReturn],
  );
  const summaryPeriod = tripPeriod.periodHourly ?? hourly;
  const historicalSummary = tripPeriod.historicalMonthIdx == null
    ? null
    : historicalRidingSummary(spot, tripPeriod.historicalMonthIdx);
  const spotWind = useMemo(
    () => summarizeSpotPageWind(summaryPeriod, sportMode, rideableThreshold, spot.id),
    [summaryPeriod, sportMode, spot.id, rideableThreshold],
  );
  const meanSpeed = historicalSummary
    ? historicalSummary.avgWindKts ?? 0
    : spotWind.avgWindSpeedKts;
  const sessionLabel = historicalSummary ? null : riderSessionLabel(
    riderThreshold, summaryPeriod.length > 0 ? meanSpeed : null,
  );
  const ridingPct = historicalSummary
    ? historicalSummary.rideableHoursPct ?? 0
    : spotWind.rideableHoursPct;

  const recentDays = days.slice(0, 7);
  const speeds = recentDays.map((d) => d.avgSpeedKts);
  const minSpeed = speeds.length > 0 ? Math.round(Math.min(...speeds)) : 0;
  const maxSpeed = speeds.length > 0 ? Math.round(Math.max(...speeds)) : 0;
  const kiteableHours = recentDays.reduce((sum, d) => sum + d.kiteableHours, 0);

  // Wind Value preserves the clicked deal rating and flight price from the URL.

  // Direction data drives the "data unverified" footnote shown below the
  // 14-day table when curation is low-confidence.
  const dir = SPOT_DIRECTIONS[spot.id];


  // Beyond the live window the table shows a climatology estimate; the rose
  // must show the same series (not the stale live 14-day data the user can't
  // see anywhere else on the page).
  const estimate = useMemo<ClimatologyEstimate>(() => {
    if (!summaryDepart || !tripBeyondForecast(hourly, summaryDepart, summaryReturn)) {
      return null;
    }
    const monthIdx = new Date(summaryDepart + "T12:00:00").getMonth();
    const series = synthClimatologyForecast(spot, monthIdx, summaryDepart, summaryReturn);
    return series.length > 0 ? { series, monthIdx } : null;
  }, [spot, hourly, summaryDepart, summaryReturn]);

  const photoCredit = getSpotImageCredit(spot.id);
  const roseSeries = useMemo(
    () => toForecastIntervals(estimate?.series ?? hourly),
    [estimate, hourly],
  );
  const roseDays = useMemo(
    () => groupForecastByDay(roseSeries, sportMode, spot.id, rideableThreshold),
    [roseSeries, sportMode, spot.id, rideableThreshold],
  );
  const hourlyForRose =
    roseDayIndex === -1 ? roseSeries : roseDays[roseDayIndex]?.all || roseSeries;

  return (
    <>
      <TopNav />

      <main className="pt-16 pb-32">
        {/* Hero Image */}
        <section className="relative h-[340px] sm:h-[440px] md:h-[530px] w-full overflow-hidden bg-surface-container">
          <Image
            src={getSpotImage(spot.id)}
            alt={spotPlaceLabel(spot.name, spot.country)}
            fill
            priority
            className="object-cover"
            sizes="(max-width: 640px) 100vw, (max-width: 1024px) 90vw, 1200px"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-surface-dim via-surface-dim/40 to-transparent" />
          {photoCredit && (
            <PhotoCreditLine
              credit={photoCredit}
              className="absolute top-3 left-3 z-10 max-w-[70%] rounded-full bg-surface-dim/60 px-3 py-1 text-on-surface backdrop-blur-md sm:top-4 sm:left-4"
            />
          )}

          {/* Heart toggle floating over the hero — stays accessible while
              the rest of the page scrolls past. Filled red when this spot
              is in profile.favoriteSpots. */}
          <button
            onClick={toggleFavorite}
            aria-label={isFavorited ? "Remove from favorites" : "Add to favorites"}
            aria-pressed={isFavorited}
            className={`absolute top-3 right-3 sm:top-4 sm:right-4 z-10 w-12 h-12 rounded-full bg-surface-dim/60 backdrop-blur-md flex items-center justify-center transition-all hover:bg-surface-dim/80 active:scale-95 ${
              isFavorited ? "text-error" : "text-on-surface"
            }`}
          >
            <span
              className="material-symbols-outlined"
              style={isFavorited ? { fontVariationSettings: "'FILL' 1" } : undefined}
            >
              favorite
            </span>
          </button>

          <div className="absolute bottom-0 left-0 px-4 pb-10 sm:p-8 sm:pb-16 w-full">
            <div className="flex flex-col gap-2">
              {/* Region · Country breadcrumb — answers "where on earth is
                  this?" before the user even reads the name. Region is
                  derived from spot.country via regionForCountry(); falls
                  back to country alone when the country isn't mapped. */}
              <span className="text-primary font-headline font-bold tracking-[0.2em] uppercase text-[10px] sm:text-xs">
                {(() => {
                  const region = regionForCountry(spot.country);
                  const parts = [
                    region,
                    spot.country,
                    spot.closestCity ? `Near ${spot.closestCity}` : null,
                  ].filter(Boolean);
                  return parts.join(" · ");
                })()}
              </span>
              <div className="flex items-end gap-3 md:gap-4 flex-wrap">
                <h1 className="text-3xl sm:text-4xl md:text-5xl lg:text-6xl font-headline font-bold tracking-tighter text-glow">
                  {spot.name}
                </h1>
                {/* Map pin + coordinates — single click-target opens
                    Google Maps centred on the spot's lat/lon. Lets the
                    user orient themselves when the spot name alone is
                    unfamiliar (e.g. "Atlantis" in Bonaire). */}
                <a
                  href={`https://www.google.com/maps/search/?api=1&query=${spot.lat},${spot.lon}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-surface-dim/60 backdrop-blur-md text-on-surface hover:text-primary hover:bg-surface-dim/80 transition-colors mb-3"
                  title="Open in Google Maps"
                >
                  <span className="material-symbols-outlined text-base">
                    location_on
                  </span>
                  <span className="text-[11px] font-mono tabular-nums tracking-tight">
                    {formatCoord(spot.lat, "lat")},{" "}
                    {formatCoord(spot.lon, "lon")}
                  </span>
                </a>
              </div>
            </div>
          </div>
        </section>

        <div className="px-4 sm:px-6 -mt-8 relative z-10 flex flex-col gap-6 sm:gap-8">
          {/* Spot Overview & Wind Value combined into a cohesive 2-card block.
              This replaces the 4 separate info cards to make it easier on the eyes. */}
          {historicalSummary && tripPeriod.historicalMonthIdx != null && (
            <p className="text-xs text-on-surface-variant">
              Typical {MONTH_NAMES_FULL[tripPeriod.historicalMonthIdx]} · historical estimate
              {historicalSummary.rideableHoursPct != null && ` · ${historicalSummary.rideableHoursPct}% of a 10-hour kiting day`}
              {historicalSummary.avgWindKts != null && ` · ${Math.round(historicalSummary.avgWindKts)} kts average`}
              . Live charts retain their own forecast date labels.
            </p>
          )}
          {sessionLabel && (
            <p className="text-xs font-semibold text-primary" title="Estimated from your gear and rider weight; local conditions also matter.">
              {sessionLabel}
            </p>
          )}
          <section className="grid md:grid-cols-3 gap-3 md:gap-4">
            <div className="order-2 md:order-none md:col-span-2 bg-surface-container px-4 py-3 md:px-5 border-2 border-white/20 shadow-sm flex flex-col justify-center rounded-xl">
              <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
                {/* Skill Levels */}
                <div className="flex flex-col gap-1.5">
                  <span className="text-[10px] uppercase tracking-widest font-bold text-on-surface-variant">
                    Suitable For
                  </span>
                  <div className="flex flex-wrap gap-1.5">
                    {spot.skillLevels.map((level) => (
                      <span key={level} className={`px-2 py-1 rounded-md text-[10px] font-bold uppercase tracking-widest bg-surface-dim whitespace-nowrap ${
                        level === "advanced" ? "text-error" :
                        level === "intermediate" ? "text-primary-fixed-dim" :
                        "text-primary"
                      }`}>
                        {level}
                      </span>
                    ))}
                  </div>
                </div>

                {/* Water Type */}
                <div className="flex flex-col gap-1.5">
                  <span className="text-[10px] uppercase tracking-widest font-bold text-on-surface-variant">
                    Water Type
                  </span>
                  <div className="flex flex-wrap gap-1.5">
                    {spot.conditions.map((cond) => (
                      <span key={cond} className="px-2 py-1 rounded-md text-[10px] font-bold uppercase tracking-widest bg-surface-dim text-on-surface whitespace-nowrap">
                        {cond}
                      </span>
                    ))}
                  </div>
                </div>

                {/* Best Season — tile shows kiteable % for the chosen
                    period (left), the period itself (middle), and the
                    historical season chip (right). */}
                <BestSeasonTile spot={spot} hourly={hourly} />
              </div>
            </div>
            
            <div className="order-1 md:order-none md:col-span-1 [&>div]:h-full flex flex-col">
              {/* Wind Value uses the rider threshold for kiteable days. */}
              <WindValueForSpot
                spot={spot}
                days={groupForecastByDay(summaryPeriod, sportMode, spot.id, rideableThreshold)}
                avgWindKts={meanSpeed}
                rideableHoursPct={ridingPct}
                historicalMonthIdx={tripPeriod.historicalMonthIdx}
                minWindKts={rideableThreshold}
              />
            </div>
          </section>

          {/* Community: upcoming public trips at this spot + CTA to add one. */}
          <div className="flex flex-col gap-3">
            <RidersHereSoon spotId={spot.id} />
            <div className="flex items-center justify-between gap-3 flex-wrap">
              <p className="text-xs text-on-surface-variant">
                Planning a trip? Let other riders know you&apos;re coming.
              </p>
              <AddTripButton spotId={spot.id} destinationId={spot.destinationId ?? null} />
            </div>
          </div>

          {/* Sport toggle: switches between Kite and Wing Foil scoring tables
              and kiteable-hour thresholds. Kept on the spot page only — it's
              where the per-spot conditions actually matter to the rider. */}
          <div className="flex items-center justify-between gap-4 flex-wrap">
            <SportToggle />
            <span className="text-xs text-on-surface-variant">
              Next 7 days · {minSpeed}-{maxSpeed} kts avg
            </span>
          </div>

          {/* Score Breakdown */}
          <section className="grid md:grid-cols-2 gap-6">
            {/* Riding Time & Quiver & Wind Rose */}
            <div className="bg-surface-container p-4 sm:p-6 md:p-8 rounded-xl border-2 border-white/20 shadow-sm md:col-span-2 grid md:grid-cols-5 gap-6 sm:gap-8 items-center">
              <div className="flex flex-col h-full justify-between md:col-span-3">
                <QuiverForPeriod hourly={hourly} spot={spot} />

                <div className="mt-6 sm:mt-8 pt-5 sm:pt-6 border-t border-outline-variant/20">
                  <FlightsUI spot={spot} kiteableHours={kiteableHours} />
                </div>
              </div>

              {/* Wind rose overlaid on a locator map. Rose disc is fully
                  see-through so the map (coastline + place names) reads
                  beneath the chart — gives wind direction physical context
                  relative to land/water without dominating. */}
              <div className="flex flex-col items-stretch justify-start md:col-span-2 h-full w-full gap-3">
                {/* Wind rose card — matches the rounded-xl border-2 white/20
                    style used by every other sub-card on this page (quiver
                    sections, wind distribution, slider). flex-1 so it grows
                    to fill the remaining height alongside the left column. */}
                <div className="relative w-full flex-1 min-h-[420px] rounded-xl border-2 border-white/20 bg-surface-container shadow-sm overflow-hidden">
                  <SpotMap
                    lat={spot.lat}
                    lng={spot.lon}
                    name={spot.name}
                    zoomDelta={0.015}
                    className="absolute inset-0 w-full h-full"
                  />
                  <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
                    <WindRose hourly={hourlyForRose} size={560} />
                  </div>
                </div>

                {/* 14-Day Toggle Slider — same border family as the rose card. */}
                <div className="w-full bg-surface-container rounded-xl p-4 shadow-sm border-2 border-white/20">
                  <div className="flex justify-between items-end w-full mb-5">
                    <button
                      onClick={() => setRoseDayIndex(-1)}
                      className={`text-[9px] font-bold uppercase tracking-tight px-2 py-0.5 rounded-full border transition-colors ${
                        roseDayIndex === -1
                          ? "text-primary border-primary/60 bg-primary/10"
                          : "text-on-surface-variant border-outline-variant/40 hover:text-on-surface hover:border-outline-variant"
                      }`}
                    >
                      All
                    </button>
                    
                    <span className="text-xs font-semibold text-primary" style={{ fontFeatureSettings: "'tnum'" }}>
                      {roseDayIndex === -1
                        ? estimate ? "Estimated Forecast" : "14-Day Forecast"
                        : roseDays[roseDayIndex]
                          ? roseDayLabel(roseDays[roseDayIndex].date)
                          : ''}
                    </span>
                  </div>
                  
                  <div className="relative w-full h-8 flex items-center group">
                    {/* Custom Track */}
                    <div className="absolute left-0 right-0 h-2 bg-surface-dim rounded-full overflow-hidden shadow-inner border-2 border-white/20">
                      <div 
                        className="absolute left-0 top-0 bottom-0 bg-primary transition-all duration-150 ease-out" 
                        style={{ width: `${((roseDayIndex + 1) / Math.max(1, roseDays.length)) * 100}%` }}
                      ></div>
                    </div>
                    
                    {/* Native Slider (Invisible but interactive) */}
                    <input
                      type="range"
                      min={-1}
                      max={Math.max(0, roseDays.length - 1)}
                      value={roseDayIndex}
                      onChange={(e) => setRoseDayIndex(Number(e.target.value))}
                      className="absolute inset-0 w-full opacity-0 cursor-grab active:cursor-grabbing z-10"
                    />
                    
                    {/* Custom Animated Thumb */}
                    <div 
                      className="absolute h-6 w-6 bg-on-surface border-[2px] border-white rounded-full shadow-[0_2px_8px_rgba(0,0,0,0.3)] pointer-events-none transition-all duration-150 ease-out group-active:scale-95 group-active:shadow-sm flex items-center justify-center"
                      style={{ 
                        left: `calc(12px + (100% - 24px) * ${((roseDayIndex + 1) / Math.max(1, roseDays.length))})`,
                        transform: 'translateX(-50%)'
                      }}
                    >
                      {/* Optional tiny grippers */}
                      <div className="flex gap-0.5 opacity-80">
                        <div className="w-[1px] h-2.5 bg-white rounded-full"></div>
                        <div className="w-[1px] h-2.5 bg-white rounded-full"></div>
                      </div>
                    </div>
                  </div>
                  <p className="mt-3 text-[10px] leading-snug text-on-surface-variant/70">
                    Same 3-hourly slots as the forecast table below. Petal
                    length = peak sustained wind; the dashed arc marks the peak
                    gust in that direction.
                  </p>
                </div>

              </div>
            </div>

          </section>

          {/* Conditions moved to top-of-page strip; the offshore warning,
              when present, remains in the top strip as the "Offshore" label.
              Keep the low-confidence data note only when it applies. */}
          {dir && dir.confidence === "low" && (
            <p className="text-[10px] text-on-surface-variant/60">
              Wind direction data unverified for this spot.
            </p>
          )}

          {/* Flights section and CTA are now inline within the Quiver card */}

          {/* 14-Day Forecast table when the trip is in range, or a climatology
              "Expected Conditions" estimate card when it's beyond the live
              window — far-future trips have no live data, so the table would
              read empty/zero for a spot that's actually reliably windy then. */}
          <ForecastOrEstimate
            spot={spot}
            hourly={hourly}
            sportMode={sportMode}
            estimate={estimate}
          />

          {/* Wind by Month chart + month-context "Best Windows" panel.
              MonthPanel reads ?month= from URL: if present, the chart
              highlights that month and a priced weekly-windows panel
              renders below. Suspense-wrapped to preserve static prerender. */}
          <MonthPanel spot={spot} />


          {/* About: short teaser + optional link to the full guide/blog.
              Full overview still feeds JSON-LD on the server page. */}
          {(aboutTeaser || aboutGuideHref) && (
            <section className="relative py-8">
              <div className="flex items-center gap-4 mb-6">
                <div className="h-[1px] flex-grow bg-outline-variant/30" />
                <h4 className="font-headline text-sm font-bold tracking-widest uppercase text-on-surface-variant">
                  About {spot.name}
                </h4>
                <div className="h-[1px] flex-grow bg-outline-variant/30" />
              </div>
              <div className="space-y-3 max-w-3xl">
                {aboutTeaser && (
                  <p className="text-on-surface-variant leading-relaxed text-lg">
                    {aboutTeaser}
                  </p>
                )}
                {aboutGuideHref && (
                  <p>
                    <Link
                      href={aboutGuideHref}
                      className="inline-flex items-center gap-1 text-primary font-medium hover:underline"
                    >
                      Read the full {spot.name} guide
                      <span aria-hidden="true">→</span>
                    </Link>
                  </p>
                )}
              </div>
            </section>
          )}

          {/* Related spots — server-rendered internal links for discovery + SEO.
              No live wind so it stays static/crawlable; nearest cluster first,
              then same country/region (see relatedSpots in lib/destinations). */}
          {related.length > 0 && (
            <section className="relative py-8">
              <div className="flex items-center gap-4 mb-6">
                <div className="h-[1px] flex-grow bg-outline-variant/30" />
                <h4 className="font-headline text-sm font-bold tracking-widest uppercase text-on-surface-variant">
                  Related Spots
                </h4>
                <div className="h-[1px] flex-grow bg-outline-variant/30" />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {related.map((s) => (
                  <Link
                    key={s.id}
                    href={`/spots/${s.id}`}
                    className="block rounded-xl border border-outline bg-surface-bright p-4 hover:border-kite-300 hover:shadow-md transition-all"
                  >
                    <h3 className="font-semibold text-on-surface">{s.name}</h3>
                    <p className="text-xs text-on-surface-variant mt-0.5">{s.country}</p>
                    <div className="flex flex-wrap gap-1.5 mt-3">
                      {s.conditions.map((c) => (
                        <Badge key={c} label={c} variant={c} />
                      ))}
                      {s.skillLevels.map((sk) => (
                        <Badge key={sk} label={sk} variant={sk} />
                      ))}
                    </div>
                  </Link>
                ))}
              </div>
            </section>
          )}

          {/* Rider reviews — after Related Spots so wind/forecast content stays primary. */}
          <section className="relative py-8">
            <SpotReviews spotId={spot.id} showVisitFeedback />
          </section>
        </div>
      </main>

      <Footer />

      <BottomNav />
    </>
  );
}
