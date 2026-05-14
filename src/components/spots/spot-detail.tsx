"use client";

import Image from "next/image";
import { KiteSpot, KiteLocation, HourlyWind } from "@/types";
import { degreesToCardinal } from "@/lib/utils";
import { SPOT_DIRECTIONS } from "@/lib/spot-directions";
import { directionVerdict } from "@/lib/direction";
import { getSpotImage } from "@/lib/spot-images";
import { SPOT_LOCAL_NOTES } from "@/lib/spot-local-notes";
import { TopNav } from "@/components/layout/top-nav";
import { BottomNav } from "@/components/layout/bottom-nav";
import { useSportMode } from "@/components/providers/sport-mode-provider";
import { calculateWindValueScore, groupForecastByDay, isDayKiteable, KITEABLE_MIN_PCT } from "@/lib/scoring";
import type { DayForecast } from "@/lib/scoring";
import { QuiverRecommendation } from "@/components/spots/quiver-recommendation";
import { WindTipPanel } from "@/components/spots/wind-tip-panel";
import { WindRose } from "@/components/spots/wind-rose";
import { SpotMap } from "@/components/spots/spot-map";
import { ForecastTable } from "@/components/spots/forecast-table";
import { SportToggle } from "@/components/ui/sport-toggle";
import { WindValueBlock } from "@/components/ui/wind-value-block";
import { Suspense, useEffect, useMemo, useState } from "react";
import { useOriginAirport } from "@/hooks/useOriginAirport";
import { useProfile } from "@/hooks/useProfile";
import { useFlightPrice } from "@/hooks/useFlightPrice";
import { FlightPriceChip } from "@/components/ui/flight-price-chip";
import { SpotAlertButton } from "@/components/ui/spot-alert-button";
import { useSearchParams } from "next/navigation";
import { regionForCountry } from "@/lib/regions";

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

function getSkillLabel(spot: KiteSpot): string {
  if (spot.skillLevels.includes("advanced")) return "Expert";
  if (spot.skillLevels.includes("intermediate")) return "Intermediate";
  return "Beginner";
}

function getSkillColor(label: string): string {
  if (label === "Expert") return "text-error";
  if (label === "Intermediate") return "text-primary-fixed-dim";
  return "text-primary";
}

function getSkillIcon(label: string): string {
  if (label === "Expert") return "skull";
  if (label === "Intermediate") return "trending_up";
  return "child_care";
}

function getBestSeasonLabel(spot: KiteSpot): string {
  const months = spot.bestMonths.sort((a, b) => a - b);
  if (months.length === 0) return "Year-round";
  return `${MONTH_NAMES_SHORT[months[0] - 1]} - ${MONTH_NAMES_SHORT[months[months.length - 1] - 1]}`;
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

function FlightsUIContent({ spot, kiteableHours }: FlightsUIProps) {
  const { origin } = useOriginAirport();
  const searchParams = useSearchParams();
  const departStr = searchParams.get("depart") ?? null;
  const returnStr  = searchParams.get("return")  ?? null;

  const { price: flightPrice, loading: flightLoading, unavailable: flightUnavailable } = useFlightPrice({
    origin: origin || null,
    destination: spot.nearestAirport,
    depart: departStr,
    returnDate: returnStr,
  });

  // RANK-04: price per kiteable hour — guard against zero kiteable hours
  const pricePerKiteableHour: string | null = (() => {
    if (!flightPrice || kiteableHours === 0) return null;
    const total = parseFloat(flightPrice.amount);
    if (isNaN(total) || total <= 0) return null;
    const perHour = total / kiteableHours;
    return `${flightPrice.currency} ${Math.round(perHour)}`;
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
              status={
                flightLoading
                  ? "loading"
                  : flightUnavailable || !flightPrice
                  ? "unavailable"
                  : "price"
              }
              price={flightPrice}
              size="md"
            />
            {pricePerKiteableHour && (
              <span className="text-sm text-on-surface-variant border-l border-outline-variant/30 pl-3">
                <span className="font-semibold text-on-surface">{pricePerKiteableHour}</span>/kiteable hr
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-3 mt-2">
            <a
              href={
                flightPrice?.deepLinkUrl ||
                buildSkyscannerUrl(origin, spot.nearestAirport, departStr, returnStr)
              }
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-primary text-on-primary font-bold text-sm uppercase tracking-wider hover:opacity-90 transition-opacity flex-1"
            >
              <span className="material-symbols-outlined text-sm">open_in_new</span>
              Book Skyscanner
            </a>
            {departStr && (
              <SpotAlertButton
                spotId={spot.id}
                origin={origin}
                destination={spot.nearestAirport}
                departEarliest={departStr}
                departLatest={returnStr ?? departStr}
                defaultPriceUsd={
                  flightPrice ? parseFloat(flightPrice.amount) : null
                }
                size="md"
              />
            )}
          </div>

          {/* Where to stay — affiliate deep-link buttons. Hotels are
              intentionally a passthrough (Phase 5 was scrapped); we just
              hand the user off to their preferred booking site with the
              destination + dates pre-filled. Trip dates are optional;
              when missing, the search lands on the destination homepage
              and the user picks their own dates. */}
          <HotelBookingButtons
            spot={spot}
            departStr={departStr}
            returnStr={returnStr}
          />
        </div>
      ) : (
        <a
          href={`https://www.skyscanner.net/transport/flights/${spot.nearestAirport.toLowerCase()}/`}
          target="_blank"
          rel="noopener noreferrer"
          className="w-full h-14 bg-gradient-to-r from-primary to-primary-container rounded-xl flex items-center justify-center gap-3 shadow-sm hover:shadow-md active:scale-[0.98] transition-all group"
        >
          <span className="font-headline font-bold text-on-primary uppercase tracking-tighter">
            Search Flights
          </span>
          <span className="material-symbols-outlined text-on-primary group-hover:translate-x-1 transition-transform">
            arrow_forward
          </span>
        </a>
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
          Search Flights
        </span>
        <span className="material-symbols-outlined text-on-primary group-hover:translate-x-1 transition-transform">
          arrow_forward
        </span>
      </a>
    </div>
  );
}

// ---- Hotel booking deep-links ------------------------------------------------
// Phase 2 keeps hotels as a pure passthrough — we send users to their preferred
// booking site with destination + dates pre-filled. Three providers cover the
// realistic kite-traveler set:
//   - Booking.com: best global coverage, especially Caribbean / Mediterranean
//   - Agoda:       best Asia inventory + deals (Bali, Phuket, Mui Ne, Boracay)
//   - Hostelworld: kite trips often skew group/budget, so a hostel option
//                  beats a third Booking-clone slot
//
// Affiliate marker comes from NEXT_PUBLIC_AFFILIATE_MARKER. When unset, the
// links still work (no commission earned). Each provider also accepts a
// per-provider override env so power-users can attribute brands separately:
//   - NEXT_PUBLIC_BOOKING_AID
//   - NEXT_PUBLIC_AGODA_CID
//   - NEXT_PUBLIC_HOSTELWORLD_AFFILIATE
//
// All env vars are NEXT_PUBLIC_ because the URLs are constructed client-side
// when the user clicks. They contain only an attribution ID, no secret.

const FALLBACK_MARKER = process.env.NEXT_PUBLIC_AFFILIATE_MARKER ?? "";
const BOOKING_AID = process.env.NEXT_PUBLIC_BOOKING_AID ?? FALLBACK_MARKER;
const AGODA_CID = process.env.NEXT_PUBLIC_AGODA_CID ?? FALLBACK_MARKER;
const HOSTELWORLD_AFFILIATE = process.env.NEXT_PUBLIC_HOSTELWORLD_AFFILIATE ?? FALLBACK_MARKER;

function buildBookingUrl(query: string, depart: string | null, returnDate: string | null): string {
  const url = new URL("https://www.booking.com/searchresults.html");
  url.searchParams.set("ss", query);
  if (depart) url.searchParams.set("checkin", depart);
  if (returnDate) url.searchParams.set("checkout", returnDate);
  if (BOOKING_AID) url.searchParams.set("aid", BOOKING_AID);
  return url.toString();
}

function buildAgodaUrl(query: string, depart: string | null, returnDate: string | null): string {
  const url = new URL("https://www.agoda.com/search");
  url.searchParams.set("city", query);
  if (depart) url.searchParams.set("checkIn", depart);
  if (returnDate) url.searchParams.set("checkOut", returnDate);
  if (AGODA_CID) url.searchParams.set("cid", AGODA_CID);
  return url.toString();
}

function buildHostelworldUrl(query: string, depart: string | null, returnDate: string | null): string {
  const url = new URL("https://www.hostelworld.com/s");
  url.searchParams.set("q", query);
  if (depart) url.searchParams.set("date-start", depart);
  if (returnDate) url.searchParams.set("date-end", returnDate);
  if (HOSTELWORLD_AFFILIATE) url.searchParams.set("affiliate", HOSTELWORLD_AFFILIATE);
  return url.toString();
}

interface HotelBookingButtonsProps {
  spot: KiteSpot;
  departStr: string | null;
  returnStr: string | null;
}

function HotelBookingButtons({ spot, departStr, returnStr }: HotelBookingButtonsProps) {
  // Search query: prefer the named city when we have one, fall back to the
  // spot's own name. Both readable, both find the right area on the booking
  // sites. Country gets appended for disambiguation (a "Sal" search without
  // "Cape Verde" lands on the wrong continent).
  const cityOrSpot = spot.closestCity || spot.name;
  const query = `${cityOrSpot}, ${spot.country}`;

  const providers: Array<{
    name: string;
    icon: string;
    href: string;
  }> = [
    { name: "Booking.com", icon: "hotel", href: buildBookingUrl(query, departStr, returnStr) },
    { name: "Agoda", icon: "apartment", href: buildAgodaUrl(query, departStr, returnStr) },
    { name: "Hostelworld", icon: "groups", href: buildHostelworldUrl(query, departStr, returnStr) },
  ];

  return (
    <div className="mt-6 pt-6 border-t border-outline-variant/15">
      <div className="flex items-center justify-between mb-3">
        <h3 className="font-headline text-lg font-bold uppercase tracking-widest text-on-surface-variant">
          Where to stay
        </h3>
        <span className="text-[11px] text-on-surface-variant/60">
          {departStr && returnStr
            ? `Pre-filled for ${departStr} → ${returnStr}`
            : "Pick your own dates"}
        </span>
      </div>
      <div className="grid grid-cols-3 gap-2">
        {providers.map((p) => (
          <a
            key={p.name}
            href={p.href}
            target="_blank"
            rel="noopener noreferrer sponsored"
            // Uniform blue resting state, uniform purple hover. The kite-app
            // tertiary token IS purple (#5e5ce6), so swapping primary→tertiary
            // on hover gives the cohesive blue-to-purple shift the user wants
            // without per-brand color noise.
            className="group/hotel inline-flex items-center justify-center gap-2 px-4 py-3 rounded-xl bg-primary/15 text-primary border border-primary/25 font-bold text-sm uppercase tracking-wider transition-all hover:bg-tertiary hover:text-on-tertiary hover:border-tertiary hover:shadow-lg hover:-translate-y-0.5 active:translate-y-0 active:scale-[0.98]"
          >
            <span className="material-symbols-outlined text-base">
              {p.icon}
            </span>
            <span className="leading-none">{p.name}</span>
          </a>
        ))}
      </div>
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
  days: DayForecast[];
  avgWindKts: number;
  rideableHoursPct: number;
}

function WindValueForSpotContent({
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
function QuiverForPeriodContent({ hourly }: { hourly: HourlyWind[] }) {
  const searchParams = useSearchParams();
  const departStr = searchParams.get("depart");
  const returnStr = searchParams.get("return");

  const { periodHourly, periodLabel } = useMemo(
    () => selectPeriodHourly(hourly, departStr, returnStr),
    [hourly, departStr, returnStr],
  );

  return (
    <QuiverRecommendation
      hourly={hourly}
      periodHourly={periodHourly}
      periodLabel={periodLabel}
    />
  );
}

function QuiverForPeriod({ hourly }: { hourly: HourlyWind[] }) {
  return (
    <Suspense fallback={<QuiverRecommendation hourly={hourly} />}>
      <QuiverForPeriodContent hourly={hourly} />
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
      periodLabel: "Next 14 Days · trip window not yet in forecast",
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

  const periodText = periodLabel ?? "Next 14 Days";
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

// ---- SpotDetail main component ----------------------------------------------
export function SpotDetail({ spot, hourly, location }: SpotDetailProps) {
  useEffect(() => {
    window.scrollTo(0, 0);
  }, []);

  const { sportMode } = useSportMode();
  const { profile, setProfile, mounted: profileMounted } = useProfile();
  const days = useMemo(() => groupForecastByDay(hourly, sportMode), [hourly, sportMode]);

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

  const today = new Date().toISOString().split("T")[0];
  const todayForecast = days.find((d) => d.date === today) ?? days[0];
  const skillLabel = getSkillLabel(spot);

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

  // Wind direction label + onshore/offshore verdict for this spot.
  // `directionFromDeg` is where the wind is coming FROM (meteorology
  // convention), which is what SPOT_DIRECTIONS is keyed to.
  const windDir = todayForecast
    ? degreesToCardinal(todayForecast.dominantDirection)
    : "N/A";
  const dir = SPOT_DIRECTIONS[spot.id];
  const verdict = todayForecast && dir
    ? directionVerdict(
        { usableDirections: dir.usableDirections, shoreNormalDeg: dir.shoreNormalDeg },
        todayForecast.dominantDirection
      )
    : "unknown";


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
            <div className="md:col-span-2 bg-surface-container px-4 py-3 md:px-5 border-2 border-white/20 shadow-sm flex flex-col justify-center rounded-xl">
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
            
            <div className="md:col-span-1 [&>div]:h-full flex flex-col">
              {/* Wind Value — adjusted rating, uses kiteable-days curve when
                  min_wind is in the URL (searched-from-deals flow). */}
              <WindValueForSpot
                days={days}
                avgWindKts={meanSpeed}
                rideableHoursPct={ridingPct}
              />
            </div>
          </section>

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
                <QuiverForPeriod hourly={hourly} />

                <div className="mt-6 sm:mt-8 pt-5 sm:pt-6 border-t border-outline-variant/20">
                  <FlightsUI spot={spot} kiteableHours={kiteableHours} />
                </div>
              </div>

              {/* Wind Rose overlaid on a static B&W locator map — coastline
                  behind the rose so wind direction reads relative to land/
                  water. Map is non-interactive (pointer-events-none) and
                  grayscaled so the rose stays the focal point. */}
              <div className="flex flex-col items-center justify-center md:col-span-2 h-full min-h-[320px] sm:min-h-[380px] w-full">
                <div className="relative w-full max-w-[380px] aspect-square mb-5 sm:mb-6">
                  {/* Interactive CartoDB map — squared off for more area and zoomed in. */}
                  <div className="absolute inset-0 rounded-xl overflow-hidden border border-black/20 bg-white shadow-sm">
                    <SpotMap
                      lat={spot.lat}
                      lng={spot.lon}
                      name={spot.name}
                      zoomDelta={0.015} // Zoomed in much closer
                      className="absolute inset-0 w-full h-full"
                    />
                  </div>
                  {/* Wind rose — overlaid on top. */}
                  <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
                    <WindRose hourly={hourlyForRose} size={360} />
                  </div>
                </div>

                {/* Sexy 14-Day Toggle Slider */}
                <div className="w-full max-w-[360px] bg-surface-container rounded-2xl p-4 shadow-sm border-2 border-white/20 mt-2">
                  <div className="flex justify-between items-end w-full mb-5">
                    <button
                      onClick={() => setRoseDayIndex(-1)}
                      className={`text-[10px] font-bold uppercase tracking-widest transition-colors ${
                        roseDayIndex === -1 ? "text-primary" : "text-on-surface-variant hover:text-on-surface"
                      }`}
                    >
                      Aggregate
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

          {/* 14-Day Forecast — Windy-style table */}
          <section>
            <div className="flex items-center gap-3 mb-4">
              <span className="material-symbols-outlined text-primary">
                calendar_today
              </span>
              <h3 className="font-headline text-2xl font-bold uppercase tracking-tight">
                14-Day Forecast
              </h3>
            </div>
            <ForecastTable hourly={hourly} sportMode={sportMode} />
          </section>

          {/* Wind AI Tip — inline on desktop */}
          <div className="hidden md:block">
            <WindTipPanel spot={spot} hourly={hourly} />
          </div>

          {/* Description + local notes */}
          {(spot.description || SPOT_LOCAL_NOTES[spot.id]) && (
            <section className="relative py-8">
              <div className="flex items-center gap-4 mb-6">
                <div className="h-[1px] flex-grow bg-outline-variant/30" />
                <h4 className="font-headline text-sm font-bold tracking-widest uppercase text-on-surface-variant">
                  Technical Overview
                </h4>
                <div className="h-[1px] flex-grow bg-outline-variant/30" />
              </div>
              <div className="space-y-4 max-w-3xl">
                {spot.description && (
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
        </div>
      </main>

      {/* Wind AI Tip — floating panel on mobile */}
      <div className="md:hidden">
        <WindTipPanel spot={spot} hourly={hourly} />
      </div>

      <BottomNav />
    </>
  );
}
