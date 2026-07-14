"use client";

import Image from "next/image";
import Link from "next/link";
import dynamic from "next/dynamic";
import { Badge } from "@/components/ui/badge";
import { KiteSpot, KiteLocation, HourlyWind, FlightPrice } from "@/types";
import { SPOT_DIRECTIONS } from "@/lib/spot-directions";
import { getSpotImage } from "@/lib/spot-images";
import { getSpotOverview } from "@/lib/spot-content";
import { ymdLocal } from "@/lib/utils";
import { SPOT_LOCAL_NOTES } from "@/lib/spot-local-notes";
import { TopNav } from "@/components/layout/top-nav";
import { BottomNav } from "@/components/layout/bottom-nav";
import { Footer } from "@/components/layout/footer";
import { useSportMode, type SportMode } from "@/components/providers/sport-mode-provider";
import {
  calculateWindValueScore,
  enumerateWeeklyWindowsForSpot,
  groupForecastByDay,
  isDayKiteable,
  KITEABLE_MIN_PCT,
} from "@/lib/scoring";
import type { DayForecast } from "@/lib/scoring";
import { useCurrency } from "@/hooks/useCurrency";
import { SpotMap } from "@/components/spots/spot-map";

// Below-the-fold heavy components — defer to keep initial hydration light.
// `ssr: false` keeps them out of the server-rendered HTML (saves bytes on the
// streamed response) and prevents the static fold from waiting on them. Users
// see the hero + wind summary immediately; charts/tables stream in as they
// scroll. Combined hydration cost trim: ~300-500ms on mobile.
const DateOptimizer = dynamic(
  () => import("@/components/deals/date-optimizer").then((m) => m.DateOptimizer),
  { ssr: false, loading: () => null },
);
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
import { Suspense, useEffect, useMemo, useState, type ReactNode } from "react";
import { useOriginAirport } from "@/hooks/useOriginAirport";
import { useProfile } from "@/hooks/useProfile";
import { useWindData } from "@/hooks/useWindData";
import { useDealPrices } from "@/hooks/useDealPrices";
import type { RoutePrice } from "@/lib/pricing";
import { FlightPriceChip } from "@/components/ui/flight-price-chip";
import { SpotAlertButton } from "@/components/ui/spot-alert-button";
import { HotelBookingButtons } from "@/components/affiliate/hotel-booking-buttons";
import { useSearchParams } from "next/navigation";
import { regionForCountry } from "@/lib/regions";
import { formatTransferLabel, relatedSpots } from "@/lib/destinations";
import { RidersHereSoon } from "@/components/community/riders-here-soon";
import { AddTripButton } from "@/components/community/add-trip-button";
import { SpotReviews } from "@/components/community/spot-reviews";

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
function buildSkyscannerUrl(
  origin: string,
  destination: string,
  depart: string | null,
  returnDate: string | null
): string {
  const fmt = (d: string) => new Date(d).toISOString().slice(2, 10).replace(/-/g, "");
  const d = depart ? fmt(depart) : "";
  const r = returnDate ? fmt(returnDate) : "";
  const base = `https://www.skyscanner.net/transport/flights/${origin.toLowerCase()}/${destination.toLowerCase()}/`;
  return d ? (r ? `${base}${d}/${r}/` : `${base}${d}/`) : base;
}

interface SpotDetailProps {
  spot: KiteSpot;
  hourly: HourlyWind[];
  location?: KiteLocation | null;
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

// Adapt the deal-engine RoutePrice to the FlightPrice shape FlightPriceChip
// renders (only amount + currency are read by the chip).
function toChipPrice(rp: RoutePrice): FlightPrice {
  return {
    amount: String(rp.currentValue ?? 0),
    currency: rp.currency,
    isRoundTrip: true,
    deepLinkUrl: rp.deepLink ?? "",
    flightOfferId: "",
    lastTicketingDate: null,
  };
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

  // Price the same window the card showed, falling back to +30/+37 so a direct
  // or shared /spots link with no date params still prices (was alert-only
  // before — the missing depart param is why the price stopped showing when
  // arriving from a Trending card). Routed through the deal engine: stable,
  // cached, no split-one-way inflation, with deal detection.
  const priceDepart = departStr ?? fallbackDepart;
  const priceReturn = returnStr ?? fallbackReturn;
  const dest = spot.nearestAirport;
  const { prices: dealPrices, loading: flightLoading } = useDealPrices({
    origin: origin || null,
    dests: [dest],
    depart: priceDepart,
    returnDate: priceReturn,
  });
  const dealPrice = dealPrices.get(dest.toUpperCase());
  const hasPrice = !!dealPrice && !dealPrice.priceUnavailable && dealPrice.currentValue != null;

  // RANK-04: price per kiteable hour — guard against zero kiteable hours
  const pricePerKiteableHour: string | null = (() => {
    if (!hasPrice || kiteableHours === 0) return null;
    const total = dealPrice!.currentValue!;
    if (total <= 0) return null;
    const perHour = total / kiteableHours;
    return `${dealPrice!.currency} ${Math.round(perHour)}`;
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
              status={flightLoading && !dealPrice ? "loading" : hasPrice ? "price" : "unavailable"}
              price={hasPrice ? toChipPrice(dealPrice!) : null}
              unavailableDeepLink={buildSkyscannerUrl(origin, dest, priceDepart, priceReturn)}
              size="md"
            />
            {hasPrice && dealPrice!.isDeal && dealPrice!.baselineValue != null && (
              <span className="text-sm text-on-surface-variant">
                usually{" "}
                <span className="line-through">
                  {dealPrice!.currency} {Math.round(dealPrice!.baselineValue)}
                </span>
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
              (hasPrice && dealPrice!.deepLink) ||
              buildSkyscannerUrl(origin, dest, priceDepart, priceReturn)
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
          href={`https://www.skyscanner.net/transport/flights/${spot.nearestAirport.toLowerCase()}/`}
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
            departEarliest={alertDepart}
            departLatest={alertReturn}
            defaultPriceUsd={hasPrice ? dealPrice!.currentValue : null}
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
        href={`https://www.skyscanner.net/transport/flights/${spot.nearestAirport.toLowerCase()}/`}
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
// Reads min_wind from the URL (so the spot page's rating reflects the threshold
// the user searched for on /deals) and computes kiteableDaysPct over the full
// 14-day forecast. Wrapped in Suspense because useSearchParams requires it
// when the parent page uses generateStaticParams.
interface WindValueForSpotProps {
  spot: KiteSpot;
  days: DayForecast[];
  avgWindKts: number;
  rideableHoursPct: number;
}

function WindValueForSpotContent({
  spot,
  days,
  avgWindKts,
  rideableHoursPct,
}: WindValueForSpotProps) {
  const searchParams = useSearchParams();
  const minWindKts = searchParams.get("min_wind")
    ? Math.max(1, Number(searchParams.get("min_wind")))
    : 15;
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

  // Climatology mode: when the chosen trip is entirely beyond the ~14-day live
  // forecast, rate this spot on the TARGET MONTH's climatology. Otherwise the
  // tile reports "0 of 14 days kiteable" for the next two weeks and flatly
  // contradicts the rating that ranked the spot for, e.g., October — the exact
  // confusion a beta tester hit.
  const departStr = searchParams.get("depart");
  const lastForecastDate = days.length ? days[days.length - 1].date : null;
  const beyondForecast =
    !!departStr && !!lastForecastDate && departStr > lastForecastDate;
  const climMonthIdx =
    beyondForecast && departStr
      ? new Date(departStr + "T12:00:00").getMonth()
      : null;
  if (
    climMonthIdx != null &&
    spot.kiteableHoursByMonth &&
    spot.kiteableHoursByMonth.length === 12
  ) {
    const hoursPerDay = spot.kiteableHoursByMonth[climMonthIdx];
    const climRidePct = Math.min(100, (hoursPerDay / 10) * 100);
    const climScore = calculateWindValueScore({
      avgWindKts: spot.meanWindKtsByMonth?.[climMonthIdx] ?? avgWindKts,
      rideableHoursPct: climRidePct,
      estimatedFlightCost,
      kiteableDaysPct: climRidePct,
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

  const { periodHourly, periodLabel } = useMemo(
    () => selectPeriodHourly(hourly, departStr, returnStr),
    [hourly, departStr, returnStr],
  );

  // Trip beyond the live window: the period slice is empty, so the quiver and
  // wind distribution would read zero for a spot that's actually reliably windy
  // that month. Feed a synthesized climatology day for the target month instead
  // so both reflect the typical conditions the spot was ranked on.
  const climMonthIdx =
    departStr && tripBeyondForecast(hourly, departStr, returnStr)
      ? new Date(departStr + "T12:00:00").getMonth()
      : null;
  const climHourly =
    climMonthIdx != null ? synthClimatologyDaytime(spot, climMonthIdx) : null;
  if (climHourly && climMonthIdx != null) {
    return (
      <QuiverRecommendation
        hourly={hourly}
        periodHourly={climHourly}
        periodLabel={`${MONTH_NAMES_FULL[climMonthIdx]} · typical`}
        hoursNoun="typical"
      />
    );
  }

  return (
    <QuiverRecommendation
      hourly={hourly}
      periodHourly={periodHourly}
      periodLabel={periodLabel}
    />
  );
}

function QuiverForPeriod({ hourly, spot }: { hourly: HourlyWind[]; spot: KiteSpot }) {
  return (
    <Suspense fallback={<QuiverRecommendation hourly={hourly} />}>
      <QuiverForPeriodContent hourly={hourly} spot={spot} />
    </Suspense>
  );
}

// Pick which slice of the 14-day hourly forecast drives the Wind Distribution
// bar, plus the human-readable label that names the period.
//
// Inputs:
//   - hourly: full Open-Meteo hourly forecast for this spot (~14 days)
//   - departStr / returnStr: ISO date strings from the URL ("2026-05-08"),
//     or null if the user is browsing without dates
//
// TODO (you): decide the policy. Considerations:
//   - depart + return both set → return only the hourly entries whose date
//     falls in [depart, return] inclusive; label = "May 8 – May 12"
//   - depart only → some kind of single-day or short window?
//   - dates outside the forecast window (e.g. depart 30 days out) → fall
//     back to the full forecast and label "Next 14 Days"? warn?
//   - neither set → return undefined slice + label "Next 14 Days"
//
// Goal: the % per bracket the rider sees should match the days they're
// actually planning to be on the water.
function selectPeriodHourly(
  hourly: HourlyWind[],
  departStr: string | null,
  returnStr: string | null,
): { periodHourly?: HourlyWind[]; periodLabel?: string } {
  if (!departStr) return { periodHourly: undefined, periodLabel: undefined };

  // Both dates → filter to [depart, return]. Single depart → just that day.
  const startKey = departStr;
  const endKey = returnStr ?? departStr;
  const filtered = hourly.filter((h) => {
    const day = h.time.split("T")[0];
    return day >= startKey && day <= endKey;
  });

  // Booking window outside the 14-day forecast (e.g. depart 30 days out)
  // → no overlap. Show the full forecast and a label that names the gap,
  // so the user isn't staring at "0 hours" without explanation.
  if (filtered.length === 0) {
    return {
      periodHourly: undefined,
      periodLabel: "Next 14 Days",
    };
  }

  const fmt = (iso: string) => {
    const d = new Date(iso + "T12:00:00");
    return Number.isNaN(d.getTime())
      ? iso
      : d.toLocaleDateString(undefined, { month: "short", day: "numeric" });
  };
  const label =
    returnStr && returnStr !== departStr
      ? `${fmt(departStr)} – ${fmt(returnStr)}`
      : fmt(departStr);

  return { periodHourly: filtered, periodLabel: label };
}

// True when the user has trip dates set and NONE of the trip falls inside
// the live forecast horizon — i.e. every forecast widget below is showing
// the next 14 days, which is NOT the trip. Used to gate the heads-up banner
// so a quiet near-term forecast for a far-off trip doesn't read as "this
// spot is dead" (the spot was ranked on its climatology for the trip month).
// Guards against past dates: only future-of-forecast trips trigger it.
function tripBeyondForecast(
  hourly: HourlyWind[],
  departStr: string | null,
  returnStr: string | null,
): boolean {
  if (!departStr || hourly.length === 0) return false;
  const startKey = departStr;
  const endKey = returnStr ?? departStr;
  const dates = hourly.map((h) => h.time.split("T")[0]);
  const overlaps = dates.some((d) => d >= startKey && d <= endKey);
  if (overlaps) return false;
  const lastForecast = dates.reduce((a, b) => (b > a ? b : a), dates[0]);
  return departStr > lastForecast;
}

// ---- Beyond-forecast climatology estimate -----------------------------------
// 08:00–18:00 inclusive = 11 daytime hours; matches the daytime filters used by
// QuiverRecommendation (buildKiteCoverage / distributeByBracket).
const ESTIMATE_DAYTIME_HOURS = 11;

// Representative planing wind for the kiteable hours when only kiteable-hours
// climatology is known. meanWindKtsByMonth covers ~77 of 416 spots;
// kiteableHoursByMonth covers all of them — so the estimate must work off the
// latter, treating mean wind as a bonus when present. Kiteable hours are ≥15 kt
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
  // planing speed. When the spot logs kiteable hours, those hours are ≥15 kt by
  // definition — floor the windy hours there so the synth stays consistent.
  let windyKts = haveMean ? meanKts! : TYPICAL_KITEABLE_KTS;
  if (windyCount > 0) windyKts = Math.max(windyKts, 15);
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

// 3-hour intervals the forecast table renders, mirrored here so the estimate's
// synthetic series lands in the same columns.
const ESTIMATE_INTERVALS = [0, 3, 6, 9, 12, 15, 18, 21];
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

// Representative monthly mean wind for the estimate: the logged mean where we
// have it (~77 spots), otherwise inferred from kiteable-hours/day (all 416).
function estimatedMeanKts(spot: KiteSpot, monthIdx: number): number | null {
  const m = spot.meanWindKtsByMonth?.[monthIdx];
  if (m != null && Number.isFinite(m)) return m;
  const k = spot.kiteableHoursByMonth?.[monthIdx];
  if (k != null && Number.isFinite(k)) return Math.round(10 + Math.min(11, Math.max(0, k)) * 0.9);
  return null;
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
  const base = estimatedMeanKts(spot, monthIdx);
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
// forecast, not "0 wind". Suspense-wrapped (reads the date param); the fallback
// is the live table (the common case) so the normal path never flashes.
function ForecastOrEstimateContent({
  spot,
  hourly,
  sportMode,
  table,
}: {
  spot: KiteSpot;
  hourly: HourlyWind[];
  sportMode: SportMode;
  table: ReactNode;
}) {
  const searchParams = useSearchParams();
  const departStr = searchParams.get("depart");
  const returnStr = searchParams.get("return");
  if (!departStr || !tripBeyondForecast(hourly, departStr, returnStr)) return <>{table}</>;
  const monthIdx = new Date(departStr + "T12:00:00").getMonth();
  const estimate = synthClimatologyForecast(spot, monthIdx, departStr, returnStr);
  if (estimate.length === 0) return <>{table}</>;
  const avgKts = Math.round(
    estimate.reduce((sum, h) => sum + h.windSpeedKts, 0) / estimate.length,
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
      <ForecastTable hourly={estimate} sportMode={sportMode} hideEnvRows />
    </section>
  );
}

function ForecastOrEstimate({
  spot,
  hourly,
  sportMode,
}: {
  spot: KiteSpot;
  hourly: HourlyWind[];
  sportMode: SportMode;
}) {
  const table = (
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
  return (
    <Suspense fallback={table}>
      <ForecastOrEstimateContent
        spot={spot}
        hourly={hourly}
        sportMode={sportMode}
        table={table}
      />
    </Suspense>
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
// Renders the Wind by Month chart and (when ?month=X is in the URL) the
// "Best Windows in [Month]" panel below it. Suspense-wrapped because
// useSearchParams bails the page out of static rendering otherwise.
interface MonthPanelProps {
  spot: KiteSpot;
}

function MonthPanelContent({ spot }: MonthPanelProps) {
  const searchParams = useSearchParams();
  const { origin: profileOrigin } = useOriginAirport();
  const { currency } = useCurrency();

  const monthParam = searchParams.get("month");
  const monthIdx = (() => {
    if (monthParam == null) return null;
    const n = Number(monthParam);
    return Number.isInteger(n) && n >= 0 && n <= 11 ? n : null;
  })();

  const urlOrigin = searchParams.get("origin") ?? "";
  const effectiveOrigin = (urlOrigin || profileOrigin || "").toUpperCase();

  const monthWindows = useMemo(() => {
    if (monthIdx == null) return [];
    return enumerateWeeklyWindowsForSpot(spot, 180, 7, 1, new Set([monthIdx]));
  }, [spot, monthIdx]);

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
          highlightMonthIdx={monthIdx ?? new Date().getMonth()}
        />
      </section>

      {monthIdx != null && monthWindows.length > 0 && (
        <section className="mt-6">
          <div className="flex items-center gap-3 mb-3">
            <span className="material-symbols-outlined text-primary">tune</span>
            <h3 className="font-headline text-2xl font-bold uppercase tracking-tight">
              Best Windows in {MONTH_NAMES_FULL[monthIdx]}
            </h3>
          </div>
          {effectiveOrigin ? (
            <DateOptimizer
              spot={spot}
              tripLenDays={7}
              origin={effectiveOrigin}
              currency={currency}
              allowedMonthIdx={monthIdx}
            />
          ) : (
            <div className="flex flex-col gap-2">
              {monthWindows.map((w) => (
                <div
                  key={w.departISO}
                  className="flex flex-wrap items-center gap-3 p-3 rounded-xl bg-surface-container-low border border-outline-variant/20"
                >
                  <div className="min-w-[120px]">
                    <div className="text-sm font-bold text-on-surface tabular-nums">
                      {shortDate(w.departISO)} – {shortDate(w.returnISO)}
                    </div>
                    <div className="text-[10px] uppercase tracking-widest text-on-surface-variant">
                      {w.monthName}
                    </div>
                  </div>
                  <div className="flex-1 flex items-center gap-2 min-w-[140px]">
                    <div className="flex-1 h-1.5 bg-surface-container-high rounded-full overflow-hidden min-w-[40px]">
                      <div
                        className="h-full bg-primary rounded-full"
                        style={{
                          width: `${Math.max(3, Math.min(100, (w.hoursPerDay / 10) * 100))}%`,
                        }}
                      />
                    </div>
                    <span className="text-xs font-medium text-on-surface-variant tabular-nums whitespace-nowrap">
                      {w.hoursPerDay.toFixed(1)}h/day
                    </span>
                  </div>
                </div>
              ))}
              <a
                href="/profile"
                className="self-start mt-2 px-3 py-1.5 rounded-lg bg-primary/10 border border-primary/30 text-primary text-[11px] font-bold tracking-widest uppercase hover:bg-primary/20 transition-colors"
              >
                Set your origin to see prices →
              </a>
            </div>
          )}
          <p className="text-[11px] text-on-surface-variant/70 mt-3">
            Wind data: 5-yr avg, ≥15 kts. Prices: single adult economy.
          </p>
        </section>
      )}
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
        highlightMonthIdx={new Date().getMonth()}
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
export function SpotDetail({ spot, hourly: serverHourly, location }: SpotDetailProps) {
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
  const { profile, setProfile, mounted: profileMounted } = useProfile();
  const days = useMemo(() => groupForecastByDay(hourly, sportMode), [hourly, sportMode]);

  const related = useMemo(() => relatedSpots(spot), [spot]);
  const overview = getSpotOverview(spot.id);

  const [roseDayIndex, setRoseDayIndex] = useState<number>(-1);

  // Heart toggle: add/remove this spot from profile.favoriteSpots. Keyed by
  // spotId so re-favoriting the same spot doesn't create duplicates and we
  // can match cleanly on the favorites journal.
  const isFavorited = profile.favoriteSpots.some((f) => f.spotId === spot.id);
  const toggleFavorite = () => {
    if (!profileMounted) return;
    if (isFavorited) {
      setProfile((prev) => ({
        ...prev,
        favoriteSpots: prev.favoriteSpots.filter((f) => f.spotId !== spot.id),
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

  // Aggregate wind stats over the visible forecast window (next 7 days)
  const recentDays = days.slice(0, 7);
  const speeds = recentDays.map((d) => d.avgSpeedKts);
  const meanSpeed =
    speeds.length > 0 ? speeds.reduce((a, b) => a + b, 0) / speeds.length : 0;
  const minSpeed = speeds.length > 0 ? Math.round(Math.min(...speeds)) : 0;
  const maxSpeed = speeds.length > 0 ? Math.round(Math.max(...speeds)) : 0;

  // Riding time %: daytime hours at/above the sport's rideable threshold
  const totalDaytimeHours = recentDays.reduce(
    (sum, d) => sum + (d.daytime.length > 0 ? d.daytime.length : d.all.length),
    0
  );
  const kiteableHours = recentDays.reduce((sum, d) => sum + d.kiteableHours, 0);
  const ridingPct =
    totalDaytimeHours > 0
      ? Math.round((kiteableHours / totalDaytimeHours) * 100)
      : 0;

  // Wind Value is computed inside <WindValueForSpot> so it can read `min_wind`
  // from the URL (searched-from-deals flow) via useSearchParams + Suspense.

  // Direction data drives the "data unverified" footnote shown below the
  // 14-day table when curation is low-confidence.
  const dir = SPOT_DIRECTIONS[spot.id];


  const hourlyForRose = roseDayIndex === -1 ? hourly : days[roseDayIndex]?.all || hourly;

  return (
    <>
      <TopNav />

      <main className="pt-16 pb-32">
        {/* Hero Image */}
        <section className="relative h-[340px] sm:h-[440px] md:h-[530px] w-full overflow-hidden bg-surface-container">
          <Image
            src={getSpotImage(spot.id)}
            alt={`${spot.name}, ${spot.country}`}
            fill
            priority
            className="object-cover"
            sizes="(max-width: 640px) 100vw, (max-width: 1024px) 90vw, 1200px"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-surface-dim via-surface-dim/40 to-transparent" />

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
                <h2 className="text-3xl sm:text-4xl md:text-5xl lg:text-6xl font-headline font-bold tracking-tighter text-glow">
                  {spot.name}
                </h2>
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
              {/* Wind Value — adjusted rating, uses kiteable-days curve when
                  min_wind is in the URL (searched-from-deals flow). */}
              <WindValueForSpot
                spot={spot}
                days={days}
                avgWindKts={meanSpeed}
                rideableHoursPct={ridingPct}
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

          {/* Rider reviews for THIS spot. Same component the community page
              uses, pinned to this spot (no picker). Reviews live where the
              booking decision happens — the community tab is the aggregate
              view, this is the point of use. */}
          <SpotReviews spotId={spot.id} />

          {/* Been-here feedback prompt — gathers low-friction signal from
              users who actually rode the spot. Dedicated Tally form (separate
              from the footer's general feedback link); spot context isn't
              passed through (yet) so all spots share this one form. */}
          <a
            href="https://tally.so/r/RGjY84"
            target="_blank"
            rel="noopener noreferrer"
            className="group/feedback flex items-center justify-between gap-3 px-5 py-4 rounded-xl border border-outline-variant/40 bg-surface-container/60 hover:bg-surface-container hover:border-primary/40 transition-all"
          >
            <div className="flex items-center gap-3 min-w-0">
              <span className="material-symbols-outlined text-primary text-2xl flex-shrink-0">rate_review</span>
              <div className="min-w-0">
                <p className="text-sm font-bold text-on-surface">Been here?</p>
                <p className="text-xs text-on-surface-variant">
                  Drop us feedback — wind conditions, photos, what worked, what didn&apos;t
                </p>
              </div>
            </div>
            <span className="material-symbols-outlined text-on-surface-variant group-hover/feedback:text-primary transition-colors flex-shrink-0">arrow_outward</span>
          </a>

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
                        ? "14-Day Forecast" 
                        : days[roseDayIndex] ? new Date(days[roseDayIndex].date).toLocaleDateString(undefined, {weekday: 'long', month: 'short', day: 'numeric'}) : ''}
                    </span>
                  </div>
                  
                  <div className="relative w-full h-8 flex items-center group">
                    {/* Custom Track */}
                    <div className="absolute left-0 right-0 h-2 bg-surface-dim rounded-full overflow-hidden shadow-inner border-2 border-white/20">
                      <div 
                        className="absolute left-0 top-0 bottom-0 bg-primary transition-all duration-150 ease-out" 
                        style={{ width: `${((roseDayIndex + 1) / days.length) * 100}%` }}
                      ></div>
                    </div>
                    
                    {/* Native Slider (Invisible but interactive) */}
                    <input
                      type="range"
                      min={-1}
                      max={days.length - 1}
                      value={roseDayIndex}
                      onChange={(e) => setRoseDayIndex(Number(e.target.value))}
                      className="absolute inset-0 w-full opacity-0 cursor-grab active:cursor-grabbing z-10"
                    />
                    
                    {/* Custom Animated Thumb */}
                    <div 
                      className="absolute h-6 w-6 bg-on-surface border-[2px] border-white rounded-full shadow-[0_2px_8px_rgba(0,0,0,0.3)] pointer-events-none transition-all duration-150 ease-out group-active:scale-95 group-active:shadow-sm flex items-center justify-center"
                      style={{ 
                        left: `calc(12px + (100% - 24px) * ${((roseDayIndex + 1) / Math.max(1, days.length))})`,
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
          <ForecastOrEstimate spot={spot} hourly={hourly} sportMode={sportMode} />

          {/* Wind by Month chart + month-context "Best Windows" panel.
              MonthPanel reads ?month= from URL: if present, the chart
              highlights that month and a priced weekly-windows panel
              renders below. Suspense-wrapped to preserve static prerender. */}
          <MonthPanel spot={spot} />


          {/* Overview prose (data-grounded, from lib/spot-content) → falls back
              to the short description. Plus curated local notes. Renders in the
              always-on tree so it ships in the server HTML for crawlers. */}
          {(overview || spot.description || SPOT_LOCAL_NOTES[spot.id]) && (
            <section className="relative py-8">
              <div className="flex items-center gap-4 mb-6">
                <div className="h-[1px] flex-grow bg-outline-variant/30" />
                <h4 className="font-headline text-sm font-bold tracking-widest uppercase text-on-surface-variant">
                  About {spot.name}
                </h4>
                <div className="h-[1px] flex-grow bg-outline-variant/30" />
              </div>
              <div className="space-y-4 max-w-3xl">
                {overview
                  ? overview.split("\n\n").map((para, i) => (
                      <p
                        key={i}
                        className="text-on-surface-variant leading-relaxed text-lg"
                      >
                        {para}
                      </p>
                    ))
                  : spot.description && (
                      <p className="text-on-surface-variant leading-relaxed text-lg">
                        {spot.description}
                      </p>
                    )}
                {SPOT_LOCAL_NOTES[spot.id] && (
                  <p className="text-on-surface-variant leading-relaxed text-lg">
                    {SPOT_LOCAL_NOTES[spot.id]}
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
        </div>
      </main>

      <Footer />

      <BottomNav />
    </>
  );
}
