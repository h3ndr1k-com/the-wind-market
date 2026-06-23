"use client";

import Image from "next/image";
import Link from "next/link";
import { useMemo } from "react";
import { useSearchParams } from "next/navigation";
import type { HourlyWind, KiteSpot } from "@/types";
import {
  representativeAirport,
  spotDirectionData,
  transferSummary,
  formatTransferLabel,
  type Destination,
} from "@/lib/destinations";
import { countryToFlag } from "@/lib/country-flag";
import { getSpotImage } from "@/lib/spot-images";
import { TopNav } from "@/components/layout/top-nav";
import { Footer } from "@/components/layout/footer";
import { DirectionRecommender } from "@/components/destinations/direction-recommender";
import { WindProfileChart } from "@/components/spots/wind-profile-chart";
import { DateOptimizer } from "@/components/deals/date-optimizer";
import {
  enumerateWeeklyWindowsForSpot,
  kiteableHoursPct,
} from "@/lib/scoring";
import { useOriginAirport } from "@/hooks/useOriginAirport";
import { useCurrency } from "@/hooks/useCurrency";
import { useWindData } from "@/hooks/useWindData";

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

interface DestinationDetailProps {
  destination: Destination;
  forecasts: Record<string, HourlyWind[]>;
}

function hasAnyDirectionData(destination: Destination): boolean {
  // Routes through spotDirectionData so SPOT_DIRECTIONS (OSM-derived, ~98%
  // coverage) is consulted before the empty type-field check.
  return destination.spots.some((s) => spotDirectionData(s) !== null);
}

function skillLabel(spot: KiteSpot): string {
  if (spot.skillLevels.includes("advanced")) return "Expert";
  if (spot.skillLevels.includes("intermediate")) return "Intermediate";
  return "Beginner";
}

function waterLabel(spot: KiteSpot): string {
  if (spot.conditions.includes("flat")) return "Flat";
  if (spot.conditions.includes("wave")) return "Wave";
  return "Chop";
}

export function DestinationDetail({
  destination,
  forecasts,
}: DestinationDetailProps) {
  const searchParams = useSearchParams();
  const departStr = searchParams.get("depart") ?? "";
  const returnStr = searchParams.get("return") ?? "";
  const originStr = searchParams.get("origin") ?? "";

  // `?month=5` (0-indexed: 5 = June) opens the "Best Windows in [Month]"
  // panel. Out-of-range or non-numeric values silently fall back to no
  // panel — defensive because this param flows in from external links and
  // we'd rather hide the section than crash on bad input.
  const monthParam = searchParams.get("month");
  const monthIdx = (() => {
    if (monthParam == null) return null;
    const n = Number(monthParam);
    return Number.isInteger(n) && n >= 0 && n <= 11 ? n : null;
  })();

  const { origin: profileOrigin } = useOriginAirport();
  const { currency } = useCurrency();

  // Pages render from the prewarmed wind cache only. Hydrate any spot whose
  // server forecast came back empty (cold cache) via /api/wind client-side.
  const missingIds = destination.spots
    .filter((s) => !forecasts[s.id]?.length)
    .map((s) => s.id);
  const { forecasts: clientForecasts } = useWindData(missingIds);
  const effectiveForecasts = useMemo(() => {
    if (!clientForecasts) return forecasts;
    const merged = { ...forecasts };
    for (const [id, hourly] of clientForecasts) merged[id] = hourly;
    return merged;
  }, [forecasts, clientForecasts]);

  // URL origin wins (deep links carry intent); fall back to the user's
  // configured home airport. Empty string means "no origin known" —
  // the panel switches to its wind-only fallback in that case.
  const effectiveOrigin = (originStr || profileOrigin || "").toUpperCase();

  const commercialAirport = representativeAirport(destination);
  const transferLine = transferSummary(destination);
  const flag = countryToFlag(destination.country);

  // The heroSpot drives the page name + image. Best-Notion-cover heuristic is
  // approximated by "first constituent" until photo curation lands; the user
  // can always rearrange spots-data.ts to control the hero choice.
  const heroSpot = destination.spots[0];
  const heroImage = getSpotImage(heroSpot.id);

  // Active transfer spot (first constituent with a transfer block) — used to
  // render the rich "Fly to BGI, 1h ferry" line beneath the airport.
  const transferSpot = destination.spots.find((s) => s.transfer != null);

  const directionDataAvailable = hasAnyDirectionData(destination);

  // Pick the spot whose climatology profile best represents this destination —
  // highest annual sum of kiteable-hours/day. Falls back to the hero spot if
  // no constituent has climatology data.
  const seasonalitySpot = useMemo(() => {
    const withProfile = destination.spots.filter(
      (s) => s.kiteableHoursByMonth && s.kiteableHoursByMonth.length === 12,
    );
    if (withProfile.length === 0) return null;
    return withProfile.reduce((best, s) => {
      const sum = (arr?: number[]) => (arr ?? []).reduce((a, b) => a + b, 0);
      return sum(s.kiteableHoursByMonth) > sum(best.kiteableHoursByMonth)
        ? s
        : best;
    });
  }, [destination.spots]);

  // Wind-only fallback list for when month is selected but no origin is
  // configured. Same enumerator as DateOptimizer so the windows line up
  // when the user later sets their origin — no surprises.
  const monthWindows = useMemo(() => {
    if (monthIdx == null || !seasonalitySpot) return [];
    return enumerateWeeklyWindowsForSpot(
      seasonalitySpot,
      180,
      7,
      1,
      new Set([monthIdx]),
    );
  }, [seasonalitySpot, monthIdx]);

  // Per-spot direction-match summary for the next 14 days. Counts daytime
  // forecast hours where the spot's usableDirections include the wind's
  // compass bearing. When direction data is missing for a spot, returns
  // null and the sub-card shows a "data coming soon" affordance.
  const matchSummaries = useMemo(() => {
    const out = new Map<string, { matchedDays: number; totalDays: number } | null>();
    for (const spot of destination.spots) {
      const hourly = effectiveForecasts[spot.id] ?? [];
      const dir = spotDirectionData(spot);
      if (!dir || hourly.length === 0) {
        out.set(spot.id, null);
        continue;
      }
      const usable = dir.usableDirections;
      // Group hourly by day and count days with at least 3 matching hours
      // at >= 12 kt (the practical kiteable floor used elsewhere in the app).
      const dayMap = new Map<string, number>();
      for (const h of hourly) {
        if (h.windSpeedKts < 12) continue;
        const compass = degreesToCompass(h.windDirectionDeg);
        if (!usable.includes(compass)) continue;
        const day = h.time.slice(0, 10);
        dayMap.set(day, (dayMap.get(day) ?? 0) + 1);
      }
      let matchedDays = 0;
      for (const count of dayMap.values()) {
        if (count >= 3) matchedDays += 1;
      }
      const totalDays = new Set(hourly.map((h) => h.time.slice(0, 10))).size;
      out.set(spot.id, { matchedDays, totalDays });
    }
    return out;
  }, [destination.spots, effectiveForecasts]);

  // Build a /spots/[id]?... link preserving trip context.
  const buildSpotHref = (spot: KiteSpot): string => {
    const params = new URLSearchParams();
    if (departStr) params.set("depart", departStr);
    if (returnStr) params.set("return", returnStr);
    if (originStr) params.set("origin", originStr);
    const qs = params.toString();
    return qs ? `/spots/${spot.id}?${qs}` : `/spots/${spot.id}`;
  };

  return (
    <>
      <TopNav />

      <main className="pt-16 pb-16 min-h-screen relative">
        {/* Hero — full-bleed image with title overlay. */}
        <section className="relative">
          <div className="relative w-full aspect-[16/9] sm:aspect-[21/9] overflow-hidden">
            <Image
              src={heroImage}
              alt={`${heroSpot.name}, ${destination.country}`}
              fill
              className="object-cover"
              sizes="100vw"
              priority
            />
            <div className="absolute inset-0 bg-gradient-to-t from-surface via-surface/50 to-transparent" />
          </div>

          <div className="px-6 md:px-12 max-w-6xl mx-auto w-full -mt-24 sm:-mt-32 relative">
            <div className="bg-surface-container-low/95 backdrop-blur rounded-2xl p-6 sm:p-8 border-2 border-white/20 shadow-2xl">
              <div className="flex items-start justify-between gap-4 flex-wrap">
                <div className="flex-1 min-w-0">
                  <h1 className="text-3xl sm:text-5xl font-headline font-bold tracking-tighter">
                    {heroSpot.name}
                    {flag ? <span className="ml-3 text-2xl">{flag}</span> : null}
                  </h1>
                  <p className="text-sm sm:text-base text-on-surface-variant mt-1">
                    {destination.country}
                    {destination.spots.length > 1 && (
                      <span className="text-on-surface-variant/70">
                        {" "}
                        · {destination.spots.length} kite spots
                      </span>
                    )}
                  </p>

                  <div className="flex flex-wrap gap-3 mt-4 text-sm">
                    <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-primary/10 border border-primary/40">
                      <span className="material-symbols-outlined text-base text-primary">
                        flight
                      </span>
                      <span className="font-bold tabular-nums">
                        {commercialAirport}
                      </span>
                    </div>
                    {transferLine !== "Direct" && (
                      <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-surface-dim/60 border border-outline-variant/40">
                        <span className="material-symbols-outlined text-base">
                          route
                        </span>
                        <span className="font-bold">{transferLine}</span>
                      </div>
                    )}
                  </div>

                  {transferSpot?.transfer && (
                    <p className="text-xs text-on-surface-variant mt-3 leading-relaxed">
                      Fly to{" "}
                      <span className="font-semibold text-on-surface">
                        {transferSpot.transfer.fromAirport}
                      </span>{" "}
                      ·{" "}
                      <span className="font-semibold text-on-surface">
                        {formatTransferLabel(transferSpot.transfer).replace(/^\+/, "")}
                      </span>{" "}
                      to {transferSpot.closestCity ?? transferSpot.name}
                      {transferSpot.transfer.approxCostUsd != null && (
                        <> · ~${transferSpot.transfer.approxCostUsd}</>
                      )}
                    </p>
                  )}
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Recommender — Plan 03.4-02 fills this with real recommendations
            once direction data is wired. Until then we render a graceful
            stub. */}
        <section className="px-6 md:px-12 max-w-6xl mx-auto w-full mt-8">
          <DirectionRecommender
            destination={destination}
            forecasts={effectiveForecasts}
            hasDirectionData={directionDataAvailable}
          />
        </section>

        {/* Constituent spots */}
        <section className="px-6 md:px-12 max-w-6xl mx-auto w-full mt-10">
          <h2 className="text-[10px] uppercase tracking-widest font-bold text-on-surface-variant mb-3">
            Spots at this destination
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {destination.spots.map((spot) => {
              const match = matchSummaries.get(spot.id);
              const ridePct =
                effectiveForecasts[spot.id]?.length > 0
                  ? kiteableHoursPct(effectiveForecasts[spot.id], 12)
                  : null;
              return (
                <Link
                  key={spot.id}
                  href={buildSpotHref(spot)}
                  className="block bg-surface-container-low rounded-xl border-2 border-white/20 hover:border-white/45 p-4 transition-colors group"
                >
                  <div className="flex items-center justify-between gap-3 mb-2">
                    <div className="min-w-0">
                      <h3 className="font-headline font-bold text-base sm:text-lg tracking-tight truncate">
                        {spot.name}
                      </h3>
                      <p className="text-xs text-on-surface-variant truncate">
                        {spot.closestCity ?? spot.country}
                      </p>
                    </div>
                    <span className="material-symbols-outlined text-on-surface-variant/60 group-hover:text-primary transition-colors">
                      arrow_forward
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 mt-2 text-[10px] uppercase font-bold tracking-widest">
                    <span className="px-2 py-0.5 rounded-full bg-primary/10 border border-primary/30 text-primary">
                      {skillLabel(spot)}
                    </span>
                    <span className="px-2 py-0.5 rounded-full bg-tertiary/10 border border-tertiary/30 text-tertiary">
                      {waterLabel(spot)}
                    </span>
                    {ridePct != null && (
                      <span className="text-on-surface-variant normal-case font-normal tracking-normal">
                        {ridePct}% riding time
                      </span>
                    )}
                  </div>

                  <p className="text-xs text-on-surface-variant mt-2 leading-snug">
                    {match
                      ? `Matches wind ${match.matchedDays} of ${match.totalDays} days`
                      : "Direction data coming soon"}
                  </p>
                </Link>
              );
            })}
          </div>
        </section>

        {/* Wind seasonality — 5-year climatology for the destination's strongest
            spot. Gives users a year-round view alongside the 14-day forecast.
            When `?month=X` is in the URL (from a homepage month-chip flow),
            the chart highlights that month and the "Best Windows" panel
            below it shows the priced weekly options for that month. */}
        {seasonalitySpot?.kiteableHoursByMonth && (
          <section className="px-6 md:px-12 max-w-6xl mx-auto w-full mt-10">
            <h2 className="text-[10px] uppercase tracking-widest font-bold text-on-surface-variant mb-3">
              {monthIdx != null
                ? `When to go in ${MONTH_NAMES_FULL[monthIdx]}`
                : "Wind seasonality"}
            </h2>
            <div className="bg-surface-container-low rounded-xl border-2 border-white/20 p-5">
              <WindProfileChart
                kiteableHoursByMonth={seasonalitySpot.kiteableHoursByMonth}
                meanWindKtsByMonth={seasonalitySpot.meanWindKtsByMonth}
                highlightMonthIdx={monthIdx ?? new Date().getMonth()}
              />
              {destination.spots.length > 1 && (
                <p className="text-[11px] text-on-surface-variant/70 mt-3">
                  Profile shown for{" "}
                  <span className="font-semibold text-on-surface">
                    {seasonalitySpot.name}
                  </span>
                  {" "}— the strongest constituent of this destination.
                </p>
              )}
            </div>
          </section>
        )}

        {/* Best Windows in [Month] — opens when a month-context URL param is
            present. With an origin, this is the full DateOptimizer (priced,
            re-sorted by wind/dollar). Without an origin, a wind-only preview
            with a CTA to set one. */}
        {monthIdx != null && seasonalitySpot && monthWindows.length > 0 && (
          <section className="px-6 md:px-12 max-w-6xl mx-auto w-full mt-6">
            <div className="flex items-center gap-3 mb-3">
              <span className="material-symbols-outlined text-primary">tune</span>
              <h3 className="font-headline text-2xl font-bold uppercase tracking-tight">
                Best Windows in {MONTH_NAMES_FULL[monthIdx]} · {seasonalitySpot.name}
              </h3>
            </div>
            {effectiveOrigin ? (
              <DateOptimizer
                spot={seasonalitySpot}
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
                <Link
                  href="/profile"
                  className="self-start mt-2 px-3 py-1.5 rounded-lg bg-primary/10 border border-primary/30 text-primary text-[11px] font-bold tracking-widest uppercase hover:bg-primary/20 transition-colors"
                >
                  Set your origin to see prices →
                </Link>
              </div>
            )}
            <p className="text-[11px] text-on-surface-variant/70 mt-3">
              Wind data: 5-yr avg, ≥15 kts. Prices: single adult economy.
            </p>
          </section>
        )}

        {/* Where to fly — small block linking to /flights with the destination's
            commercial airport pre-filled. Mirrors the spot detail page's
            Search Flights CTA. */}
        <section className="px-6 md:px-12 max-w-6xl mx-auto w-full mt-10">
          <a
            href={buildFlightsHref(originStr, commercialAirport, departStr, returnStr, heroSpot.id)}
            className="block w-full h-14 bg-gradient-to-r from-primary to-primary-container rounded-xl flex items-center justify-center gap-3 shadow-sm hover:shadow-md active:scale-[0.98] transition-all group"
          >
            <span className="font-headline font-bold text-on-primary uppercase tracking-tighter">
              Search Flights
            </span>
            <span className="material-symbols-outlined text-on-primary group-hover:translate-x-1 transition-transform">
              arrow_forward
            </span>
          </a>
        </section>
      </main>

      <Footer />
    </>
  );
}

function buildFlightsHref(
  origin: string,
  destination: string,
  depart: string,
  returnDate: string,
  spotId: string,
): string {
  const params = new URLSearchParams();
  if (origin) params.set("origin", origin);
  params.set("destination", destination);
  if (depart) params.set("depart", depart);
  if (returnDate) params.set("return", returnDate);
  params.set("spot", spotId);
  return `/flights?${params.toString()}`;
}

// Local copy of the helper from destinations.ts — keeps the import surface
// tight (we use it only here, and destinations.ts already exports
// `degreesToCompass`; importing it would mean adding it back to the public
// surface). Inline is fine — both definitions stay in sync via the unit test
// on the destinations helper.
function degreesToCompass(
  deg: number,
): "N" | "NE" | "E" | "SE" | "S" | "SW" | "W" | "NW" {
  const normalized = (((deg % 360) + 360) % 360 + 22.5) % 360;
  const buckets = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"] as const;
  return buckets[Math.floor(normalized / 45)];
}
