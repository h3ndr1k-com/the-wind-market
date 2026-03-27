"use client";

import Image from "next/image";
import Link from "next/link";
import { KiteSpot, KiteLocation, HourlyWind } from "@/types";
import { degreesToCardinal } from "@/lib/utils";
import { getSpotImage } from "@/lib/spot-images";
import { ThemeToggle } from "@/components/theme-toggle";
import { useSportMode } from "@/components/providers/sport-mode-provider";
import { groupForecastByDay } from "@/lib/scoring";
import { QuiverRecommendation } from "@/components/spots/quiver-recommendation";
import { WindTipPanel } from "@/components/spots/wind-tip-panel";
import { StarRating } from "@/components/ui/star-rating";
import { WindRose } from "@/components/spots/wind-rose";
import { ForecastTable } from "@/components/spots/forecast-table";
import { SportToggle } from "@/components/ui/sport-toggle";
import { useMemo } from "react";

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

interface SpotDetailProps {
  spot: KiteSpot;
  hourly: HourlyWind[];
  location?: KiteLocation | null;
}

export function SpotDetail({ spot, hourly, location }: SpotDetailProps) {
  const { sportMode } = useSportMode();
  const days = useMemo(() => groupForecastByDay(hourly, sportMode), [hourly, sportMode]);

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
  const reliabilityPct =
    recentDays.length > 0
      ? Math.round((reliableDays / recentDays.length) * 100)
      : 0;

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
  const consistencyPct = Math.min(100, Math.max(20, Math.round(100 - stdev * 5)));

  // Speed range
  const minSpeed = speeds.length > 0 ? Math.round(Math.min(...speeds)) : 0;
  const maxSpeed = speeds.length > 0 ? Math.round(Math.max(...speeds)) : 0;

  // ROI score (simulated)
  const roiScore = Math.min(9.9, Number(windScore) * 0.85 + 1.5).toFixed(1);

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

  // Wind direction label
  const windDir = todayForecast
    ? degreesToCardinal(todayForecast.dominantDirection)
    : "N/A";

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

          {/* Sport Toggle */}
          <div className="flex items-center justify-between">
            <SportToggle />
            <span className="text-xs text-on-surface-variant">
              Next 7 days · {minSpeed}-{maxSpeed} kts avg
            </span>
          </div>

          {/* Score Breakdown */}
          <section className="grid md:grid-cols-2 gap-6">
            {/* Riding Time */}
            <div className="bg-surface-container-low p-8 rounded-xl border border-outline-variant/10">
              <div className="flex justify-between items-end mb-8">
                <div>
                  <h3 className="font-headline text-2xl font-bold">
                    Riding Time
                  </h3>
                  <p className="text-on-surface-variant text-sm">
                    Next 7 days · {sportMode === "wing" ? "10+" : "15+"}kts hours
                  </p>
                </div>
                <div className="text-right">
                  <span className="text-4xl font-headline font-bold text-primary">
                    ~{kiteableHours}
                  </span>
                  <span className="text-sm text-on-surface-variant ml-1">hrs</span>
                  <p className="text-xs text-on-surface-variant mt-0.5">
                    {sportMode === "wing" ? "wing" : "kite"} time
                  </p>
                </div>
              </div>

              <div className="space-y-6 mb-8">
                <div className="space-y-2">
                  <div className="flex justify-between text-xs font-medium uppercase tracking-tighter">
                    <span>Reliability</span>
                    <span className="text-primary">{reliableDays}/{recentDays.length} days rideable</span>
                  </div>
                  <div className="h-1 bg-surface-container-highest w-full overflow-hidden">
                    <div
                      className="h-full bg-primary"
                      style={{ width: `${reliabilityPct}%` }}
                    />
                  </div>
                </div>
                <div className="space-y-2">
                  <div className="flex justify-between text-xs font-medium uppercase tracking-tighter">
                    <span>Strength</span>
                    <span className="text-primary">
                      {minSpeed}-{maxSpeed}kts
                    </span>
                  </div>
                  <div className="h-1 bg-surface-container-highest w-full overflow-hidden">
                    <div
                      className="h-full bg-primary"
                      style={{
                        width: `${Math.min(100, (meanSpeed / 30) * 100)}%`,
                      }}
                    />
                  </div>
                </div>
                <div className="space-y-2">
                  <div className="flex justify-between text-xs font-medium uppercase tracking-tighter">
                    <span>Consistency</span>
                    <span className="text-primary">
                      {consistencyPct >= 80
                        ? "Steady"
                        : consistencyPct >= 50
                          ? "Variable"
                          : "Gusty"}
                    </span>
                  </div>
                  <div className="h-1 bg-surface-container-highest w-full overflow-hidden">
                    <div
                      className="h-full bg-primary"
                      style={{ width: `${consistencyPct}%` }}
                    />
                  </div>
                </div>
              </div>

              {/* Wind Rose — full width on mobile, side on desktop */}
              <div className="flex justify-center">
                <WindRose hourly={hourly} size={240} />
              </div>
            </div>

            {/* Trip Score */}
            <div className="bg-surface-container-low p-8 rounded-xl border border-outline-variant/10">
              <div className="flex justify-between items-end mb-8">
                <div>
                  <h3 className="font-headline text-2xl font-bold">
                    Trip Score
                  </h3>
                  <p className="text-on-surface-variant text-sm">
                    Overall trip quality
                  </p>
                </div>
                <StarRating score={Number(roiScore) / 2} size="md" showNumeric />
              </div>
              <div className="space-y-6">
                <div className="space-y-2">
                  <div className="flex justify-between text-xs font-medium uppercase tracking-tighter">
                    <span>Flight Cost</span>
                    <span className="text-tertiary">
                      {price.display.length <= 1 ? "Budget" : price.display.length === 2 ? "Moderate" : "Premium"}
                    </span>
                  </div>
                  <div className="h-1 bg-surface-container-highest w-full overflow-hidden">
                    <div
                      className="h-full bg-tertiary"
                      style={{
                        width: `${100 - price.display.length * 20}%`,
                      }}
                    />
                  </div>
                </div>
                <div className="space-y-2">
                  <div className="flex justify-between text-xs font-medium uppercase tracking-tighter">
                    <span>Accommodation</span>
                    <span className="text-tertiary">Premium Value</span>
                  </div>
                  <div className="h-1 bg-surface-container-highest w-full overflow-hidden">
                    <div className="h-full bg-tertiary" style={{ width: "85%" }} />
                  </div>
                </div>

                {/* Riding Time */}
                <div className="space-y-3 pt-2">
                  <div className="flex justify-between items-end">
                    <span className="text-xs font-bold uppercase tracking-widest text-on-surface-variant">
                      Riding Time
                    </span>
                    <span className="text-xl font-headline font-bold text-on-surface">
                      ~{kiteableHours}
                      <span className="text-xs text-on-surface-variant ml-1">
                        hrs
                      </span>
                    </span>
                  </div>
                  <div className="relative h-4 w-full rounded-full overflow-hidden bg-surface-container-highest ring-1 ring-outline-variant/10">
                    <div className="absolute inset-0 riding-time-gradient opacity-60" />
                    <div
                      className="absolute top-0 bottom-0 w-1.5 bg-on-surface shadow-[0_0_10px_currentColor] z-10 rounded-full dark:shadow-[0_0_10px_rgba(255,255,255,0.8)]"
                      style={{ left: `${ridingPct}%` }}
                    />
                    <div className="absolute inset-0 bg-on-surface/15" />
                  </div>
                </div>
              </div>
            </div>

            {/* Quiver Recommendation */}
            <div className="md:col-span-2">
              <QuiverRecommendation hourly={hourly} />
            </div>
          </section>

          {/* Conditions */}
          <section className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="bg-surface-container p-6 rounded-xl flex items-start gap-4">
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

            <div className="bg-surface-container p-6 rounded-xl flex items-start gap-4">
              <div className="bg-primary/10 p-3 rounded-lg">
                <span className="material-symbols-outlined text-primary">
                  air
                </span>
              </div>
              <div>
                <span className="block text-on-surface-variant text-[10px] uppercase font-bold tracking-widest mb-1">
                  Wind Direction
                </span>
                <span className="text-lg font-headline font-semibold">
                  {windDir}
                </span>
              </div>
            </div>

            <div className="bg-surface-container p-6 rounded-xl flex items-start gap-4">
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

      {/* Book CTA */}
      <div className="fixed bottom-24 left-1/2 -translate-x-1/2 w-full px-6 max-w-xl z-50">
        <button className="w-full h-14 bg-gradient-to-r from-primary to-primary-container rounded-xl flex items-center justify-center gap-3 shadow-2xl shadow-primary/20 active:scale-[0.98] transition-all group">
          <span className="font-headline font-bold text-on-primary uppercase tracking-tighter">
            Book This Trip
          </span>
          <span className="material-symbols-outlined text-on-primary group-hover:translate-x-1 transition-transform">
            arrow_forward
          </span>
        </button>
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
