"use client";

import Image from "next/image";
import Link from "next/link";
import { KiteSpot, KiteLocation, HourlyWind } from "@/types";
import { degreesToCardinal } from "@/lib/utils";
import { SPOT_DIRECTIONS } from "@/lib/spot-directions";
import { directionVerdict } from "@/lib/direction";
import { getSpotImage } from "@/lib/spot-images";
import { ThemeToggle } from "@/components/theme-toggle";
import { useSportMode } from "@/components/providers/sport-mode-provider";
import { groupForecastByDay } from "@/lib/scoring";
import { QuiverRecommendation } from "@/components/spots/quiver-recommendation";
import { WindTipPanel } from "@/components/spots/wind-tip-panel";
import { WindRose } from "@/components/spots/wind-rose";
import { ForecastTable } from "@/components/spots/forecast-table";
import { SportToggle } from "@/components/ui/sport-toggle";
import { Suspense, useEffect, useMemo, useState } from "react";
import { useOriginAirport } from "@/hooks/useOriginAirport";
import { useFlightPrice } from "@/hooks/useFlightPrice";
import { FlightPriceChip } from "@/components/ui/flight-price-chip";
import { useSearchParams } from "next/navigation";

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

function getPriceLevel(spot: KiteSpot): { display: string; dim: string } {
  const country = spot.country.toLowerCase();
  if (
    country.includes("egypt") ||
    country.includes("vietnam") ||
    country.includes("philippines") ||
    country.includes("morocco")
  ) {
    return { display: "$", dim: "$$$" };
  }
  if (
    country.includes("brazil") ||
    country.includes("mexico") ||
    country.includes("greece") ||
    country.includes("canary")
  ) {
    return { display: "$$", dim: "$$" };
  }
  return { display: "$$$", dim: "$" };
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
    <>
      {/* Flights section — only shown when origin is set */}
      {origin && (
        <section className="bg-surface-container p-6 rounded-xl border border-outline-variant/20 shadow-sm">
          <div className="flex items-center gap-2 mb-4">
            <span className="material-symbols-outlined text-primary">flight_takeoff</span>
            <h3 className="font-headline text-lg font-bold uppercase tracking-widest text-on-surface-variant">
              Flights from {origin}
            </h3>
          </div>

          <div className="flex flex-col gap-4">
            {/* Price chip — md size for detail page */}
            <div className="flex items-center gap-3">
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
            </div>

            {/* Price per kiteable hour — RANK-04 */}
            {pricePerKiteableHour && (
              <p className="text-sm text-on-surface-variant">
                <span className="font-semibold text-on-surface">{pricePerKiteableHour}</span>
                {" "}per kiteable hour
              </p>
            )}

            {/* Book CTA */}
            <a
              href={
                flightPrice?.deepLinkUrl ||
                buildSkyscannerUrl(origin, spot.nearestAirport, departStr, returnStr)
              }
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-2 px-5 py-3 rounded-xl bg-primary text-on-primary font-bold text-sm uppercase tracking-wider hover:opacity-90 transition-opacity w-fit"
            >
              <span className="material-symbols-outlined text-sm">open_in_new</span>
              Book on Skyscanner
            </a>
          </div>
        </section>
      )}

      {/* Fixed bottom Book CTA */}
      <div className="fixed bottom-24 left-1/2 -translate-x-1/2 w-full px-6 max-w-xl z-50">
        <a
          href={
            origin
              ? (flightPrice?.deepLinkUrl || buildSkyscannerUrl(origin, spot.nearestAirport, departStr, returnStr))
              : `https://www.skyscanner.net/transport/flights/${spot.nearestAirport.toLowerCase()}/`
          }
          target="_blank"
          rel="noopener noreferrer"
          className="w-full h-14 bg-gradient-to-r from-primary to-primary-container rounded-xl flex items-center justify-center gap-3 shadow-2xl shadow-primary/20 active:scale-[0.98] transition-all group"
        >
          <span className="font-headline font-bold text-on-primary uppercase tracking-tighter">
            {origin ? "Book on Skyscanner" : "Search Flights"}
          </span>
          <span className="material-symbols-outlined text-on-primary group-hover:translate-x-1 transition-transform">
            arrow_forward
          </span>
        </a>
      </div>
    </>
  );
}

// Fallback shown while FlightsUIContent is resolving (Suspense boundary)
function FlightsUIFallback({ spot }: { spot: KiteSpot }) {
  return (
    <div className="fixed bottom-24 left-1/2 -translate-x-1/2 w-full px-6 max-w-xl z-50">
      <a
        href={`https://www.skyscanner.net/transport/flights/${spot.nearestAirport.toLowerCase()}/`}
        target="_blank"
        rel="noopener noreferrer"
        className="w-full h-14 bg-gradient-to-r from-primary to-primary-container rounded-xl flex items-center justify-center gap-3 shadow-2xl shadow-primary/20 active:scale-[0.98] transition-all group"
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

// ---- FlightsUI: Suspense wrapper ---------------------------------------------
function FlightsUI({ spot, kiteableHours }: FlightsUIProps) {
  return (
    <Suspense fallback={<FlightsUIFallback spot={spot} />}>
      <FlightsUIContent spot={spot} kiteableHours={kiteableHours} />
    </Suspense>
  );
}

// ---- SpotDetail main component ----------------------------------------------
export function SpotDetail({ spot, hourly, location }: SpotDetailProps) {
  useEffect(() => {
    window.scrollTo(0, 0);
  }, []);

  const { sportMode } = useSportMode();
  const days = useMemo(() => groupForecastByDay(hourly, sportMode), [hourly, sportMode]);

  const [roseDayIndex, setRoseDayIndex] = useState<number>(-1);

  const today = new Date().toISOString().split("T")[0];
  const todayForecast = days.find((d) => d.date === today) ?? days[0];
  const skillLabel = getSkillLabel(spot);
  const price = getPriceLevel(spot);

  // Calculate aggregate scores
  const recentDays = days.slice(0, 7);
  const avgScore =
    recentDays.length > 0
      ? recentDays.reduce((sum, d) => sum + d.score, 0) / recentDays.length
      : 0;
  const windScore = (avgScore / 10).toFixed(1);

  // Reliability: % of days with score >= 60
  const reliableDays = recentDays.filter((d) => d.score >= 60).length;

  // Consistency: based on stddev of speeds
  const speeds = recentDays.map((d) => d.avgSpeedKts);
  const meanSpeed =
    speeds.length > 0 ? speeds.reduce((a, b) => a + b, 0) / speeds.length : 0;
  const variance =
    speeds.length > 1
      ? speeds.reduce((sum, s) => sum + (s - meanSpeed) ** 2, 0) /
        speeds.length
      : 0;
  const stdev = Math.sqrt(variance);

  // Speed range
  const minSpeed = speeds.length > 0 ? Math.round(Math.min(...speeds)) : 0;
  const maxSpeed = speeds.length > 0 ? Math.round(Math.max(...speeds)) : 0;


  // Riding time %
  const totalDaytimeHours = recentDays.reduce(
    (sum, d) => sum + (d.daytime.length > 0 ? d.daytime.length : d.all.length),
    0
  );
  const kiteableHours = recentDays.reduce((sum, d) => sum + d.kiteableHours, 0);
  const ridingPct =
    totalDaytimeHours > 0
      ? Math.round((kiteableHours / totalDaytimeHours) * 100)
      : 0;

  // 3-star rating: combination of flight cost, wind amount, and riding capability
  const costFactor = 4 - price.display.length; // Budget=3, Moderate=2, Premium=1
  const windFactor = Math.min(3, Number(windScore) * 0.3); // Map 0-10 to 0-3
  const ridingFactor = (ridingPct / 100) * 3;
  const tripScore3Star = Math.min(3, (costFactor + windFactor + ridingFactor) / 3);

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
      {/* Top Navigation */}
      <header className="fixed top-0 w-full z-50 bg-surface-dim/40 backdrop-blur-xl flex justify-between items-center px-6 h-16">
        <div className="flex items-center gap-4">
          <Link
            href="/"
            className="text-primary hover:opacity-80 transition-opacity"
          >
            <span className="material-symbols-outlined">arrow_back</span>
          </Link>
          <h1 className="font-headline font-bold text-lg tracking-tight text-on-surface">
            Spot Details
          </h1>
        </div>
        <div className="flex items-center gap-3"><ThemeToggle /><button className="text-primary hover:opacity-80 transition-opacity">
          <span className="material-symbols-outlined">favorite</span>
        </button></div>
      </header>

      <main className="pb-32">
        {/* Hero Image */}
        <section className="relative h-[530px] w-full overflow-hidden bg-surface-container">
          <Image
            src={getSpotImage(spot.locationSlug)}
            alt={`${spot.name}, ${spot.country}`}
            fill
            priority
            className="object-cover"
            sizes="100vw"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-surface-dim via-surface-dim/40 to-transparent" />
          <div className="absolute bottom-0 left-0 p-8 w-full">
            <div className="flex flex-col gap-2">
              <span className="text-primary font-headline font-bold tracking-[0.2em] uppercase text-xs">
                {spot.country}
              </span>
              <h2 className="text-5xl md:text-7xl font-headline font-bold tracking-tighter text-glow">
                {spot.name}
              </h2>
            </div>
          </div>
        </section>

        <div className="px-6 -mt-8 relative z-10 flex flex-col gap-8">
          {/* Quick Stats Bento */}
          <section className="grid grid-cols-2 md:grid-cols-3 gap-4">
            <div className="glass-panel p-6 rounded-xl flex flex-col gap-1">
              <span className="text-on-surface-variant text-xs uppercase tracking-widest font-medium">
                Rating
              </span>
              <div className="flex items-center gap-2">
                <span className="text-2xl font-headline font-semibold text-primary">
                  {(3.5 + avgScore / 25).toFixed(1)}
                </span>
                <span
                  className="material-symbols-outlined text-sm text-tertiary"
                  style={{ fontVariationSettings: "'FILL' 1" }}
                >
                  star
                </span>
              </div>
            </div>

            <div className="glass-panel p-6 rounded-xl flex flex-col gap-1">
              <span className="text-on-surface-variant text-xs uppercase tracking-widest font-medium">
                Value
              </span>
              <div className="flex items-center gap-1">
                <span className="text-2xl font-headline font-semibold text-primary">
                  {price.display}
                </span>
                <span className="text-on-surface-variant/50 text-2xl font-headline font-semibold">
                  {price.dim}
                </span>
              </div>
            </div>

            <div className="glass-panel p-6 rounded-xl col-span-2 md:col-span-1 flex flex-col gap-1 border-l-2 border-error/50">
              <span className="text-on-surface-variant text-xs uppercase tracking-widest font-medium">
                Difficulty
              </span>
              <div className="flex items-center gap-3">
                <span
                  className={`text-2xl font-headline font-semibold ${getSkillColor(skillLabel)}`}
                >
                  {skillLabel}
                </span>
                <span
                  className={`material-symbols-outlined ${getSkillColor(skillLabel)}`}
                >
                  {getSkillIcon(skillLabel)}
                </span>
              </div>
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
            <div className="bg-surface-container p-6 md:p-8 rounded-xl border border-outline-variant/20 shadow-sm md:col-span-2 grid md:grid-cols-5 gap-8 items-center">
              <div className="flex flex-col h-full justify-between md:col-span-3">
                <div>
                  <div className="mb-0">
                    <div className="flex justify-between items-start mb-6">
                      <div className="flex flex-col gap-1">
                        <div className="flex items-center gap-2">
                          <h3 className="font-headline text-lg font-bold uppercase tracking-widest text-on-surface-variant">
                            Trip Score
                          </h3>
                          <div className="flex items-center">
                            {[1, 2, 3].map((star) => {
                              const roundedScore = Math.round(tripScore3Star * 2) / 2;
                              const isFull = roundedScore >= star;
                              const isHalf = roundedScore === star - 0.5;

                              return (
                                <span
                                  key={star}
                                  className={`material-symbols-outlined text-[18px] ${
                                    isFull || isHalf ? "text-tertiary" : "text-outline-variant/30"
                                  }`}
                                  style={{ fontVariationSettings: isFull || isHalf ? "'FILL' 1" : "'FILL' 0" }}
                                >
                                  {isHalf ? 'star_half' : 'star'}
                                </span>
                              );
                            })}
                          </div>
                        </div>
                        <p className="text-xs text-on-surface-variant">Combined value rating</p>
                      </div>
                    </div>

                    <div className="space-y-6">
                      {/* Riding Time - Replaced with Gradient */}
                      <div className="space-y-3">
                        <div className="flex justify-between items-end">
                          <span className="text-xs font-bold uppercase tracking-widest text-on-surface-variant">
                            Total Riding Time
                          </span>
                          <span className="text-xl font-headline font-bold text-on-surface">
                            ~{kiteableHours}
                            <span className="text-xs text-on-surface-variant ml-1">
                              hrs
                            </span>
                          </span>
                        </div>
                        <div className="relative h-4 w-full rounded-full overflow-hidden bg-surface-container-highest ring-1 ring-outline-variant/10 shadow-inner">
                          <div className="absolute inset-0 riding-time-gradient opacity-60" />
                          <div
                            className="absolute top-0 bottom-0 w-1.5 bg-on-surface shadow-[0_0_10px_currentColor] z-10 rounded-full dark:shadow-[0_0_10px_rgba(255,255,255,0.8)]"
                            style={{ left: `${ridingPct}%` }}
                          />
                          <div className="absolute inset-0 bg-on-surface/15" />
                        </div>
                      </div>

                      {/* Flight Cost */}
                      <div className="space-y-2">
                        <div className="flex justify-between text-xs font-medium uppercase tracking-tighter">
                          <span className="text-on-surface-variant tracking-widest font-bold">FLIGHT COST</span>
                          <span className="text-tertiary font-bold tracking-widest">
                            {price.display.length <= 1 ? "BUDGET" : price.display.length === 2 ? "MODERATE" : "PREMIUM"}
                          </span>
                        </div>
                        <div className="h-1.5 bg-surface-container-highest w-full rounded-full overflow-hidden shadow-inner flex">
                          <div
                            className={`h-full bg-tertiary rounded-full`}
                            style={{
                              width: `${(4 - price.display.length) * 33.33}%`,
                            }}
                          />
                        </div>
                      </div>
                    </div>
                  </div>
                </div>

                <div className="pt-8 border-t border-outline-variant/10">
                  <QuiverRecommendation hourly={hourly} />
                </div>
              </div>

              {/* Wind Rose — blown up and interactive */}
              <div className="flex flex-col items-center justify-center md:col-span-2 h-full min-h-[300px]">
                <div className="scale-110 origin-center mb-10">
                  <WindRose hourly={hourlyForRose} size={280} />
                </div>

                {/* 14-Day Toggle Slider */}
                <div className="w-full max-w-[260px] pb-2">
                  <div className="flex justify-between items-center w-full text-[10px] font-bold uppercase tracking-widest mb-3" style={{ fontFeatureSettings: "'tnum'" }}>
                    <button
                      onClick={() => setRoseDayIndex(-1)}
                      className={`transition-colors ${roseDayIndex === -1 ? "text-primary border-b-2 border-primary pb-0.5" : "text-on-surface-variant hover:text-on-surface"}`}
                    >
                      14-Day
                    </button>
                    <span className="text-primary">
                      {roseDayIndex !== -1 && days[roseDayIndex] ? new Date(days[roseDayIndex].date).toLocaleDateString(undefined, {weekday: 'short', month: 'short', day: 'numeric'}) : ''}
                    </span>
                    <button
                      onClick={() => setRoseDayIndex(days.length - 1)}
                      className={`text-on-surface-variant hover:text-on-surface transition-colors ${roseDayIndex === days.length - 1 ? 'text-primary' : ''}`}
                    >
                      Day {days.length}
                    </button>
                  </div>
                  <input
                    type="range"
                    min={-1}
                    max={days.length - 1}
                    value={roseDayIndex}
                    onChange={(e) => setRoseDayIndex(Number(e.target.value))}
                    className="w-full accent-primary cursor-grab active:cursor-grabbing"
                  />
                </div>
              </div>
            </div>

          </section>

          {/* Conditions */}
          <section className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="bg-surface-container p-6 rounded-xl flex items-start gap-4 border border-outline-variant/20 shadow-sm">
              <div className="bg-primary/10 p-3 rounded-lg">
                <span className="material-symbols-outlined text-primary">
                  waves
                </span>
              </div>
              <div>
                <span className="block text-on-surface-variant text-[10px] uppercase font-bold tracking-widest mb-1">
                  Water Type
                </span>
                <span className="text-lg font-headline font-semibold">
                  {spot.conditions
                    .map((c) => c.charAt(0).toUpperCase() + c.slice(1))
                    .join(" / ")}
                </span>
              </div>
            </div>

            <div
              className={`p-6 rounded-xl flex items-start gap-4 border shadow-sm ${
                verdict === "offshore"
                  ? "bg-error-container/30 border-error/60"
                  : verdict === "onshore"
                    ? "bg-primary/5 border-primary/30"
                    : "bg-surface-container border-outline-variant/20"
              }`}
            >
              <div
                className={`p-3 rounded-lg ${
                  verdict === "offshore"
                    ? "bg-error/15"
                    : verdict === "onshore"
                      ? "bg-primary/15"
                      : "bg-primary/10"
                }`}
              >
                <span
                  className={`material-symbols-outlined ${
                    verdict === "offshore" ? "text-error" : "text-primary"
                  }`}
                >
                  {verdict === "offshore" ? "warning" : "air"}
                </span>
              </div>
              <div className="min-w-0">
                <span className="block text-on-surface-variant text-[10px] uppercase font-bold tracking-widest mb-1">
                  Wind Direction
                </span>
                <span className="text-lg font-headline font-semibold block">
                  {windDir}
                </span>
                {verdict !== "unknown" && (
                  <span
                    className={`text-[10px] uppercase tracking-widest font-bold ${
                      verdict === "offshore"
                        ? "text-error"
                        : verdict === "onshore"
                          ? "text-primary"
                          : "text-on-surface-variant"
                    }`}
                  >
                    {verdict === "offshore"
                      ? "Offshore — don't kite"
                      : verdict === "onshore"
                        ? "Onshore — safe"
                        : "Side-shore"}
                  </span>
                )}
                {dir && dir.confidence === "low" && (
                  <span className="block text-[9px] text-on-surface-variant/60 mt-0.5">
                    Direction data unverified
                  </span>
                )}
              </div>
            </div>

            <div className="bg-surface-container p-6 rounded-xl flex items-start gap-4 border border-outline-variant/20 shadow-sm">
              <div className="bg-primary/10 p-3 rounded-lg">
                <span className="material-symbols-outlined text-primary">
                  calendar_month
                </span>
              </div>
              <div>
                <span className="block text-on-surface-variant text-[10px] uppercase font-bold tracking-widest mb-1">
                  Best Season
                </span>
                <span className="text-lg font-headline font-semibold">
                  {getBestSeasonLabel(spot)}
                </span>
              </div>
            </div>
          </section>

          {/* Flights section (inline) + fixed Book CTA — Suspense-wrapped for useSearchParams */}
          <FlightsUI spot={spot} kiteableHours={kiteableHours} />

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

          {/* Description */}
          <section className="relative py-8">
            <div className="flex items-center gap-4 mb-6">
              <div className="h-[1px] flex-grow bg-outline-variant/30" />
              <h4 className="font-headline text-sm font-bold tracking-widest uppercase text-on-surface-variant">
                Technical Overview
              </h4>
              <div className="h-[1px] flex-grow bg-outline-variant/30" />
            </div>
            <p className="text-on-surface-variant leading-relaxed text-lg max-w-3xl">
              {spot.description}
            </p>
          </section>
        </div>
      </main>

      {/* Wind AI Tip — floating panel on mobile */}
      <div className="md:hidden">
        <WindTipPanel spot={spot} hourly={hourly} />
      </div>

      {/* Bottom Nav */}
      <nav className="fixed bottom-0 left-0 w-full flex justify-around items-center px-4 pb-6 pt-3 bg-surface-dim z-50 border-t border-outline-variant/20 shadow-[0_-4px_24px_rgba(0,0,0,0.08)]">
        <Link
          href="/"
          className="flex flex-col items-center justify-center text-primary bg-primary/10 rounded-xl px-3 py-1"
        >
          <span className="material-symbols-outlined">explore</span>
          <span className="text-[10px] font-medium tracking-wide uppercase mt-1">
            Explore
          </span>
        </Link>
        <Link
          href="/"
          className="flex flex-col items-center justify-center text-on-surface/60 px-3 py-1 hover:text-primary transition-colors"
        >
          <span className="material-symbols-outlined">sailing</span>
          <span className="text-[10px] font-medium tracking-wide uppercase mt-1">
            Trips
          </span>
        </Link>
        <Link
          href="/"
          className="flex flex-col items-center justify-center text-on-surface/60 px-3 py-1 hover:text-primary transition-colors"
        >
          <span className="material-symbols-outlined">wind_power</span>
          <span className="text-[10px] font-medium tracking-wide uppercase mt-1">
            Alerts
          </span>
        </Link>
        <Link
          href="/"
          className="flex flex-col items-center justify-center text-on-surface/60 px-3 py-1 hover:text-primary transition-colors"
        >
          <span className="material-symbols-outlined">person</span>
          <span className="text-[10px] font-medium tracking-wide uppercase mt-1">
            Profile
          </span>
        </Link>
      </nav>
    </>
  );
}
