"use client";

import Link from "next/link";
import { useMemo } from "react";
import { useSportMode } from "@/components/providers/sport-mode-provider";
import { useWindData } from "@/hooks/useWindData";
import { KiteSpot, KiteLocation, HourlyWind } from "@/types";
import { scoreWind, groupForecastByDay, isDayKiteableAt } from "@/lib/scoring";
import { Badge } from "@/components/ui/badge";
import { WindIndicator } from "@/components/ui/wind-indicator";
import { degreesToCardinal } from "@/lib/utils";
import { windQualityLabel, windChipStyle } from "@/lib/wind-color";
import { directionVerdict } from "@/lib/direction";
import { SPOT_DIRECTIONS } from "@/lib/spot-directions";
import { SPORT_CONFIG } from "@/lib/sport-config";
import { HotelBookingButtons } from "@/components/affiliate/hotel-booking-buttons";
import { BottomNav } from "@/components/layout/bottom-nav";

const MONTH_NAMES = [
  "Jan", "Feb", "Mar", "Apr", "May", "Jun",
  "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
];

interface SpotMiniCardProps {
  spot: KiteSpot;
  forecast: HourlyWind[];
}

function SpotMiniCard({ spot, forecast }: SpotMiniCardProps) {
  const { sportMode } = useSportMode();
  const days = groupForecastByDay(forecast, sportMode, spot.id);
  const today = new Date().toISOString().split("T")[0];
  const todayForecast = days.find((d) => d.date === today) ?? days[0];
  const wind = todayForecast
    ? { avgSpeedKts: todayForecast.avgSpeedKts, dominantDirection: todayForecast.dominantDirection }
    : scoreWind(forecast.slice(0, 24), sportMode);
  const dir = SPOT_DIRECTIONS[spot.id];
  const verdict = dir
    ? directionVerdict(
        {
          usableDirections: dir.usableDirections,
          shoreNormalDeg: dir.shoreNormalDeg,
        },
        wind.dominantDirection,
      )
    : "unknown";
  const offshore = verdict === "offshore";
  const label = offshore ? "Offshore" : windQualityLabel(wind.avgSpeedKts);
  const badgeStyle = offshore
    ? { backgroundColor: "rgba(107,114,128,0.18)", color: "#9ca3af" }
    : windChipStyle(wind.avgSpeedKts);

  return (
    <Link
      href={`/spots/${spot.id}`}
      className="block rounded-xl border border-outline bg-surface-bright p-4 hover:border-kite-300 hover:shadow-md transition-all"
    >
      <div className="flex items-start justify-between gap-2 mb-3">
        <div>
          <h3 className="font-semibold text-on-surface">{spot.name}</h3>
          <p className="text-xs text-on-surface-variant mt-0.5 line-clamp-1">{spot.description}</p>
        </div>
        <span className="shrink-0 text-xs font-semibold rounded-full px-2 py-0.5" style={badgeStyle}>
          {label}
        </span>
      </div>

      {/* Wind info */}
      <div className="flex items-center gap-3 mb-3">
        <div className="flex items-baseline gap-1">
          <span className="text-2xl font-bold text-on-surface">
            {Math.round(wind.avgSpeedKts)}
          </span>
          <span className="text-xs text-on-surface-variant">kts</span>
        </div>
        <WindIndicator directionDeg={wind.dominantDirection} speedKts={wind.avgSpeedKts} size="sm" />
        <span className="text-xs text-on-surface-variant">
          {degreesToCardinal(wind.dominantDirection)}
        </span>
      </div>

      {/* Conditions + skill badges */}
      <div className="flex flex-wrap gap-1.5">
        {spot.conditions.map((c) => (
          <Badge key={c} label={c} variant={c} />
        ))}
        {spot.skillLevels.map((s) => (
          <Badge key={s} label={s} variant={s} />
        ))}
      </div>
    </Link>
  );
}

interface LocationDetailProps {
  location: KiteLocation;
  spots: KiteSpot[];
  forecasts: Record<string, HourlyWind[]>;
}

export function LocationDetail({ location, spots, forecasts }: LocationDetailProps) {
  const { sportMode } = useSportMode();

  // Pages render from the prewarmed wind cache only. Hydrate any spot whose
  // server forecast came back empty (cold cache) via /api/wind client-side.
  const missingIds = spots.filter((s) => !forecasts[s.id]?.length).map((s) => s.id);
  const { forecasts: clientForecasts } = useWindData(missingIds);
  const effectiveForecasts = useMemo(() => {
    if (!clientForecasts) return forecasts;
    const merged = { ...forecasts };
    for (const [id, hourly] of clientForecasts) merged[id] = hourly;
    return merged;
  }, [forecasts, clientForecasts]);

  // Find best wind among child spots for the hero card
  const spotWindData = spots.map((spot) => {
    const hourly = effectiveForecasts[spot.id] ?? [];
    const days = groupForecastByDay(hourly, sportMode, spot.id);
    const today = new Date().toISOString().split("T")[0];
    const todayForecast = days.find((d) => d.date === today) ?? days[0];
    return { spot, todayForecast, hourly };
  });

  const minKts = SPORT_CONFIG[sportMode].minKts;
  const bestToday = spotWindData
    .filter((d) => d.todayForecast)
    .sort((a, b) => {
      const aRide = isDayKiteableAt(a.todayForecast!, a.spot.id, minKts) ? 1 : 0;
      const bRide = isDayKiteableAt(b.todayForecast!, b.spot.id, minKts) ? 1 : 0;
      if (aRide !== bRide) return bRide - aRide;
      return (b.todayForecast?.avgSpeedKts ?? 0) - (a.todayForecast?.avgSpeedKts ?? 0);
    })[0];

  // Aggregate conditions and skill levels
  const allConditions = [...new Set(spots.flatMap((s) => s.conditions))];
  const allSkillLevels = [...new Set(spots.flatMap((s) => s.skillLevels))];

  return (
    <>
    <main className="min-h-screen bg-surface-bright pb-24 md:pb-0">
      {/* Hero */}
      <section className="relative bg-gradient-to-br from-kite-950 via-kite-800 to-kite-600 overflow-hidden">
        <div className="absolute inset-0 opacity-10">
          <div className="absolute top-10 left-10 w-72 h-72 rounded-full bg-surface-bright blur-3xl" />
          <div className="absolute bottom-0 right-10 w-96 h-96 rounded-full bg-kite-400 blur-3xl" />
        </div>

        <div className="relative max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10 md:py-16">
          <Link
            href="/"
            className="inline-flex items-center gap-1.5 text-sm text-white/60 hover:text-white mb-8 transition-colors"
          >
            ← All destinations
          </Link>

          <div className="flex flex-col md:flex-row md:items-end md:justify-between gap-6">
            <div>
              <h1 className="text-3xl md:text-5xl font-bold text-white">{location.name}</h1>
              <p className="text-lg text-white/60 mt-1">{location.country}</p>
              <p className="text-base text-white/70 mt-3 max-w-2xl leading-relaxed">
                {location.description}
              </p>
              <div className="flex items-center gap-3 mt-4">
                <span className="text-sm text-white/50 bg-surface-bright/10 px-3 py-1 rounded-full">
                  {spots.length} {spots.length === 1 ? "spot" : "spots"}
                </span>
                <span className="text-sm text-white/50 bg-surface-bright/10 px-3 py-1 rounded-full font-mono">
                  {location.nearestAirport}
                </span>
              </div>
            </div>

            {bestToday?.todayForecast && (
              <div className="shrink-0 bg-surface-bright/10 backdrop-blur-md border border-white/20 rounded-2xl p-5 min-w-[200px]">
                <p className="text-xs font-semibold text-white/50 uppercase tracking-wider mb-1">
                  Best wind right now
                </p>
                <p className="text-sm text-white/70 mb-2">{bestToday.spot.name}</p>
                <div className="flex items-baseline gap-1.5">
                  <span className="text-4xl font-bold text-white">
                    {Math.round(bestToday.todayForecast.avgSpeedKts)}
                  </span>
                  <span className="text-sm text-white/60">kts</span>
                </div>
                <p className="text-sm text-white/70 mt-1">
                  {degreesToCardinal(bestToday.todayForecast.dominantDirection)} · Gusts{" "}
                  {Math.round(bestToday.todayForecast.peakSpeedKts)} kts
                </p>
                <p className="text-xs text-white/50 mt-1">
                  {bestToday.todayForecast.kiteableHours}h {sportMode === "wing" ? "wingable" : sportMode === "windsurf" ? "sailable" : "kiteable"}
                </p>
              </div>
            )}
          </div>
        </div>
      </section>

      {/* Spots */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10 md:py-14">
        <h2 className="text-xl md:text-2xl font-bold text-on-surface mb-1">
          Spots in {location.name}
        </h2>
        <p className="text-sm text-on-surface-variant mb-6">
          {spots.length} {spots.length === 1 ? "spot" : "spots"} — click any to see the full 14-day forecast
        </p>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {spots.map((spot) => (
            <SpotMiniCard
              key={spot.id}
              spot={spot}
              forecast={effectiveForecasts[spot.id] ?? []}
            />
          ))}
        </div>
      </section>

      {/* Where to stay — affiliate deep-links to Booking.com / Agoda / Hostelworld
          pre-filled with the location's search query. No dates available at the
          location level; users pick on the booking site. */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pb-10 md:pb-14">
        <HotelBookingButtons searchQuery={`${location.name}, ${location.country}`} />
      </section>

      {/* Location info */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pb-12 md:pb-20">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {/* Conditions */}
          <div className="rounded-2xl border border-outline p-6 space-y-5">
            <h3 className="text-lg font-bold text-on-surface">Location Details</h3>

            <div>
              <p className="text-xs font-semibold text-on-surface-variant uppercase tracking-wider mb-2">
                Water Conditions
              </p>
              <div className="flex flex-wrap gap-2">
                {allConditions.map((c) => (
                  <Badge key={c} label={c} variant={c} />
                ))}
              </div>
            </div>

            <div>
              <p className="text-xs font-semibold text-on-surface-variant uppercase tracking-wider mb-2">
                Skill Levels
              </p>
              <div className="flex flex-wrap gap-2">
                {allSkillLevels.map((s) => (
                  <Badge key={s} label={s} variant={s} />
                ))}
              </div>
            </div>

            <div>
              <p className="text-xs font-semibold text-on-surface-variant uppercase tracking-wider mb-2">
                Nearest Airport
              </p>
              <span className="inline-block text-sm font-semibold text-on-surface font-mono bg-surface-container px-3 py-1.5 rounded-lg">
                {location.nearestAirport}
              </span>
            </div>
          </div>

          {/* Best months */}
          <div className="rounded-2xl border border-outline p-6">
            <h3 className="text-lg font-bold text-on-surface mb-4">Best Months</h3>
            <div className="grid grid-cols-6 gap-2">
              {MONTH_NAMES.map((name, i) => {
                const month = i + 1;
                const isBest = location.bestMonths.includes(month);
                return (
                  <div
                    key={name}
                    className={`rounded-lg py-2 text-center text-xs font-semibold ${
                      isBest
                        ? "bg-kite-500 text-white"
                        : "bg-surface-container text-on-surface-variant"
                    }`}
                  >
                    {name}
                  </div>
                );
              })}
            </div>
            <p className="text-xs text-on-surface-variant mt-3">Blue = prime kite season</p>
          </div>
        </div>

        {/* Flight CTA */}
        <div className="mt-6 rounded-2xl bg-gradient-to-r from-kite-50 to-sky-50 border border-kite-100 p-6 text-center">
          <p className="text-sm font-medium text-on-surface-variant">
            ✈️ Flight search to {location.nearestAirport} — coming soon
          </p>
        </div>
      </section>
    </main>
    <BottomNav />
    </>
  );
}
