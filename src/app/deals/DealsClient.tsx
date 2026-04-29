"use client";

import { useEffect, useMemo, useState } from "react";
import { useSearchParams, useRouter } from "next/navigation";
import { KiteSpot, RankedSpot, WaterCondition, SkillLevel } from "@/types";
import {
  rankSpotsForWindow,
  rankSpotsByClimatology,
  calculateWindValueScore,
  kiteableHoursPct,
  KITEABLE_MIN_PCT,
} from "@/lib/scoring";
import { regionForCountry } from "@/lib/regions";
import { curatedSpots } from "@/lib/curated-spots";
import { useSportMode } from "@/components/providers/sport-mode-provider";
import { useWindData } from "@/hooks/useWindData";
import { useGeolocation } from "@/hooks/useGeolocation";
import { useOriginAirport } from "@/hooks/useOriginAirport";
import { useFlightPricesBatch, routeKey } from "@/hooks/useFlightPricesBatch";
import { TopNav } from "@/components/layout/top-nav";
import { Footer } from "@/components/layout/footer";
import { AlertSubscribeButton } from "@/components/ui/alert-subscribe-button";
import { SpotDealCard } from "@/components/spots/spot-deal-card";

type SortMode = "windValue" | "windOnly" | "bestPrice";

interface DealsClientProps {
  spots: KiteSpot[];
}

function formatDisplayDate(dateStr: string): string {
  const d = new Date(dateStr + "T12:00:00");
  return d.toLocaleDateString("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
  });
}

const SORT_OPTIONS: { value: SortMode; label: string; icon: string }[] = [
  { value: "windValue", label: "Wind Value", icon: "trending_up" },
  { value: "windOnly",  label: "Wind Only",  icon: "air" },
  { value: "bestPrice", label: "Best Price", icon: "payments" },
];

function SkeletonCard() {
  return (
    <div className="bg-surface-container-low rounded-2xl border border-outline-variant/10 overflow-hidden animate-pulse">
      <div className="h-1 bg-surface-container" />
      <div className="p-6 space-y-4">
        <div className="flex justify-between">
          <div className="space-y-2">
            <div className="h-6 w-40 bg-surface-container rounded" />
            <div className="h-3 w-24 bg-surface-container rounded" />
          </div>
          <div className="h-8 w-20 bg-surface-container rounded-lg" />
        </div>
        <div className="grid grid-cols-3 gap-4">
          {[1, 2, 3].map((i) => (
            <div key={i} className="h-20 bg-surface-container rounded-xl" />
          ))}
        </div>
      </div>
    </div>
  );
}

// Cap matches MAX_SPOT_IDS in /api/wind/route.ts. Open-Meteo limits force a
// pre-selection step: we climatology-rank the user's filtered candidate pool
// and only fetch live forecasts for the top N.
const MAX_LIVE_CANDIDATES = 30;

export function DealsClient({ spots }: DealsClientProps) {
  const searchParams = useSearchParams();
  const router = useRouter();
  const { location } = useGeolocation();
  const { sportMode } = useSportMode();
  const { origin, setOrigin, clearOrigin } = useOriginAirport();
  const [sortMode, setSortMode] = useState<SortMode>("windValue");
  // Paginate results: start at 10, "Load more" reveals the next 10.
  const [visibleCount, setVisibleCount] = useState<number>(10);

  const city = searchParams.get("city") || searchParams.get("from") || "";
  const departStr = searchParams.get("depart") || "";
  const returnStr = searchParams.get("return") || "";

  // Filters from search window (see search-window.tsx handleSearch)
  const minWind = searchParams.get("min_wind")
    ? Number(searchParams.get("min_wind"))
    : null;
  const minRide = searchParams.get("min_ride")
    ? Number(searchParams.get("min_ride"))
    : null;
  const maxPriceUsd = searchParams.get("max_price")
    ? Number(searchParams.get("max_price"))
    : null;
  const waterConditions = (searchParams.get("water") || "")
    .split(",")
    .filter(Boolean) as WaterCondition[];
  const skillLevels = (searchParams.get("skill") || "")
    .split(",")
    .filter(Boolean) as SkillLevel[];
  // Destination scope: "spot" | "country" | "region" | "world" (default: world)
  const destType = searchParams.get("dest_type") || "world";
  const destValue = searchParams.get("dest") || "";

  // Default rideable threshold when the user hasn't specified a min wind.
  // 15 kts is the practical kite floor per user domain knowledge (12m kite
  // rides from 15 kts up; lower wind is the waiting-on-the-beach zone).
  const rideableThreshold = minWind ?? 15;

  // Count active filters for the UI indicator — excludes the default "world" scope
  // and origin (which is a free-text input, not a filter).
  const activeFilterCount =
    (minWind != null ? 1 : 0) +
    (minRide != null ? 1 : 0) +
    (maxPriceUsd != null ? 1 : 0) +
    (waterConditions.length > 0 ? 1 : 0) +
    (skillLevels.length > 0 ? 1 : 0) +
    (destType !== "world" && destValue ? 1 : 0);

  // OBS-03: log sort mode changes
  function handleSortChange(mode: SortMode) {
    console.log(`[deals] sort_mode_selected=${mode}`);
    setSortMode(mode);
  }

  /**
   * Decides whether a ranked spot should be shown given the user's filters.
   *
   * TODO (design decision — see comments in DealsClient for trade-offs):
   *   1. minWind: compare against avgWindSpeedKts, peakWindSpeedKts, or
   *      "has at least N kiteable hours at >= minWind" (check ranked.forecast)?
   *   2. waterConditions: require ANY overlap with spot.conditions (inclusive)
   *      or require EVERY selected condition to be present (strict)?
   *   3. skillLevels: same question — any overlap vs. all required?
   *
   * Return true to keep the spot in the deals list, false to drop it.
   */
  function matchesFilters(ranked: RankedSpot): boolean {
    // Destination scope: filter by spot / country / region (world = no filter)
    if (destType === "spot" && destValue) {
      if (ranked.spot.id !== destValue) return false;
    } else if (destType === "country" && destValue) {
      if (ranked.spot.country.toLowerCase() !== destValue.toLowerCase()) return false;
    } else if (destType === "region" && destValue) {
      if (regionForCountry(ranked.spot.country) !== destValue) return false;
    }

    // Wind: no hard filter. rankSpotsForWindow ranks by kiteableDaysPct,
    // so low-wind spots land at the bottom with a low star rating and an
    // explanation line ("only X of Y days ≥ Z kts"). This surfaces the
    // honest trade-off instead of silently hiding everything.

    // Kite time %: what fraction of daytime trip hours meet the wind threshold.
    // Threshold = user's min wind (if set) else 12 kts default.
    // Skip when we have no forecast data for this spot (avoids killing all spots
    // when the target date is beyond the 16-day horizon).
    if (minRide != null && ranked.forecast.length > 0) {
      const pct = kiteableHoursPct(ranked.forecast, rideableThreshold);
      if (pct < minRide) return false;
    }

    // Water: OR semantics — spot needs ANY of the selected conditions.
    // Checking both "flat" and "wave" means "show me spots that have either".
    if (
      waterConditions.length > 0 &&
      !waterConditions.some((c) => ranked.spot.conditions.includes(c))
    ) {
      return false;
    }

    // Skill: OR semantics — spot supports ANY of the selected skill levels.
    if (
      skillLevels.length > 0 &&
      !skillLevels.some((s) => ranked.spot.skillLevels.includes(s))
    ) {
      return false;
    }

    return true;
  }

  const departDate = departStr ? new Date(departStr) : null;
  const returnDate = returnStr ? new Date(returnStr) : null;

  const tripDays =
    departDate && returnDate
      ? Math.max(
          1,
          Math.round(
            (returnDate.getTime() - departDate.getTime()) /
              (1000 * 60 * 60 * 24)
          )
        )
      : 7;

  // Build the trip window:
  //   fixed dates → [depart, return]
  //   flex mode   → [today, today + trip_len]
  //   neither     → [today, today + 3]  ("right now" — 3-day outlook)
  const tripWindow = useMemo(() => {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    if (departDate && returnDate) {
      return { start: departDate, end: returnDate };
    }
    const tripLenParam = searchParams.get("trip_len");
    const days = tripLenParam ? Math.max(1, Number(tripLenParam)) : 3;
    const end = new Date(today);
    end.setDate(end.getDate() + days);
    return { start: today, end };
  }, [departDate, returnDate, searchParams]);

  // Effective ISO dates for the flight-price lookup. When the user lands
  // without explicit dates (flex mode or bare /deals URL), useFlightPrice
  // would otherwise bail on the missing depart and silently render "—" on
  // every card. Falling back to tripWindow keeps prices flowing — same
  // window the wind ranking already uses, so the price + wind data agree.
  const isoDate = (d: Date) => d.toISOString().slice(0, 10);
  const effectiveDepart = departStr || isoDate(tripWindow.start);
  const effectiveReturn = returnStr || isoDate(tripWindow.end);

  // Pre-selection: apply hard filters (destination + water + skill) to the
  // full spot list BEFORE picking candidates, climatology-rank what's left,
  // and only fetch live forecasts for the top N. Soft filters (min_ride %)
  // still run after the live forecasts arrive.
  const liveCandidates = useMemo(() => {
    const curated = curatedSpots(spots);
    const filtered = curated.filter((spot) => {
      if (destType === "spot" && destValue && spot.id !== destValue) return false;
      if (
        destType === "country" &&
        destValue &&
        spot.country.toLowerCase() !== destValue.toLowerCase()
      ) return false;
      if (destType === "region" && destValue && regionForCountry(spot.country) !== destValue) {
        return false;
      }
      if (
        waterConditions.length > 0 &&
        !waterConditions.some((c) => spot.conditions.includes(c))
      ) return false;
      if (
        skillLevels.length > 0 &&
        !skillLevels.some((s) => spot.skillLevels.includes(s))
      ) return false;
      return true;
    });
    const month = tripWindow.start.getMonth() + 1;
    return rankSpotsByClimatology(filtered, month, sportMode).slice(0, MAX_LIVE_CANDIDATES);
  }, [spots, destType, destValue, waterConditions, skillLevels, tripWindow, sportMode]);

  const candidateIds = useMemo(
    () => liveCandidates.map((s) => s.id),
    [liveCandidates],
  );

  const { forecasts, loading, error } = useWindData(candidateIds);

  const { rankedSpots, forecastUnavailable } = useMemo(() => {
    if (!forecasts) return { rankedSpots: [] as RankedSpot[], forecastUnavailable: false };

    const ranked = rankSpotsForWindow(
      liveCandidates,
      forecasts,
      tripWindow.start,
      tripWindow.end,
      location,
      rideableThreshold
    );
    // If NOT A SINGLE SPOT has usable forecast data, that's a service-level
    // failure (Open-Meteo down, rate-limited, or cache poisoned). Surface it
    // distinctly so the user doesn't blame their filters for an empty page.
    const anySpotHasData = ranked.some((r) => (r.totalDays ?? 0) > 0);

    // Hide both sub-floor spots AND spots with no usable forecast data (fetch
    // failed or beyond 16-day horizon). A 0-kt card is never useful — better
    // to omit it than to show a blank "0 kts" result that looks broken.
    const filtered = ranked.filter(
      (r) => (r.totalDays ?? 0) > 0 && (r.kiteableDaysPct ?? 0) >= KITEABLE_MIN_PCT
    );
    return { rankedSpots: filtered, forecastUnavailable: !anySpotHasData };
  }, [liveCandidates, forecasts, tripWindow, location, rideableThreshold]);

  // Lift flight prices up to the parent so we can sort Best Price by them.
  // Cards still call useFlightPriceAnalysis individually for quartiles, but
  // their useFlightPrice call short-circuits when an injected price is passed.
  const priceRoutes = useMemo(
    () =>
      origin
        ? rankedSpots.map((r) => ({
            origin,
            destination: r.spot.nearestAirport,
            depart: effectiveDepart,
            returnDate: effectiveReturn,
          }))
        : [],
    [rankedSpots, origin, effectiveDepart, effectiveReturn],
  );
  const { prices: liftedPrices } = useFlightPricesBatch(priceRoutes);

  // OBS-02: log top-3 Wind Value stars on every wind data load
  useEffect(() => {
    if (rankedSpots.length === 0) return;
    const top3 = rankedSpots.slice(0, 3);
    top3.forEach((s, i) => {
      const score = calculateWindValueScore({
        avgWindKts: s.avgWindSpeedKts,
        rideableHoursPct:
          s.forecast.length > 0 ? kiteableHoursPct(s.forecast, rideableThreshold) : 0,
        estimatedFlightCost: null,
      });
      console.log(
        `[deals][OBS-02] rank=${i + 1} spot=${s.spot.name} windScore=${s.windScore} windValueStars=${score.stars}`
      );
    });
  }, [rankedSpots, rideableThreshold]);

  // Sort based on selected mode. Best Price uses lifted prices below; the
  // other modes only need the wind data already in rankedSpots.
  const sortedSpots = useMemo(() => {
    const list = rankedSpots.filter(matchesFilters);
    const windValueOf = (s: RankedSpot) =>
      calculateWindValueScore({
        avgWindKts: s.avgWindSpeedKts,
        rideableHoursPct:
          s.forecast.length > 0 ? kiteableHoursPct(s.forecast, rideableThreshold) : 0,
        estimatedFlightCost: null,
      }).stars;

    switch (sortMode) {
      case "windOnly":
        // Pure wind: raw avg speed, peak as tiebreaker. windScore is a
        // composite that mixes proximity and kiteable %, which isn't what
        // "Wind Only" advertises.
        return list.sort((a, b) => {
          const diff = b.avgWindSpeedKts - a.avgWindSpeedKts;
          if (Math.abs(diff) > 0.5) return diff;
          return b.peakWindSpeedKts - a.peakWindSpeedKts;
        });
      case "bestPrice": {
        // Sort by cheapest flight first using the prices lifted into the
        // parent. Spots with no price (or while loading) sink to the bottom
        // sorted by windScore as a sensible secondary order.
        const priceOf = (s: RankedSpot): number => {
          if (!origin) return Infinity;
          const k = routeKey({
            origin,
            destination: s.spot.nearestAirport,
            depart: effectiveDepart,
          });
          const p = liftedPrices.get(k);
          return p ? parseFloat(p.amount) : Infinity;
        };
        return list.sort((a, b) => {
          const pa = priceOf(a);
          const pb = priceOf(b);
          if (pa !== pb) return pa - pb;
          return b.windScore - a.windScore;
        });
      }
      case "windValue":
      default:
        // When two spots have meaningfully different Wind Value stars, stars
        // win. When stars are near-tied (≤ 0.5 apart), prefer the closer
        // spot — answers the user's ask: "from Montreal, Texas/Mexico should
        // appear before Asia/Europe even if the far one has marginally more
        // wind." Proximity still matters inside `windScore` via compositeScore,
        // but the bucketing here makes it visible near the top of the list.
        return list.sort((a, b) => {
          const starsA = windValueOf(a);
          const starsB = windValueOf(b);
          const starDiff = starsB - starsA;
          if (Math.abs(starDiff) > 0.5) return starDiff;
          return b.proximityScore - a.proximityScore;
        });
    }
    // matchesFilters closes over searchParams-derived values (destType,
    // destValue, etc.); listing them all would bloat the deps list. The
    // searchParams ref is stable per navigation so referencing it is enough
    // to re-sort when filters change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rankedSpots, sortMode, rideableThreshold, liftedPrices, origin, effectiveDepart]);

  // Reset pagination when filters or sort change — otherwise a user who
  // scrolled to 30 on a big list silently keeps 30 showing after a new search.
  useEffect(() => {
    setVisibleCount(10);
  }, [sortedSpots.length, sortMode]);

  return (
    <>
      <TopNav />

      <main className="pt-20 pb-16 min-h-screen">
        {/* Header */}
        <div className="px-6 md:px-12 py-8 relative overflow-hidden">
          <div className="absolute -top-20 -right-20 w-80 h-80 bg-primary/10 blur-[100px] rounded-full" />

          <button
            onClick={() => router.back()}
            className="flex items-center gap-1 text-sm text-on-surface-variant hover:text-primary transition-colors mb-6"
          >
            <span className="material-symbols-outlined text-sm">
              arrow_back
            </span>
            Back to search
          </button>

          <h1 className="text-4xl md:text-5xl font-headline font-bold tracking-tighter mb-3">
            {city ? (
              <>
                Deals from{" "}
                <span className="text-primary italic">{city}</span>
              </>
            ) : (
              <>
                Best <span className="text-primary italic">wind deals</span>
              </>
            )}
          </h1>

          {departStr && returnStr && (
            <p className="text-on-surface-variant text-lg">
              {formatDisplayDate(departStr)} —{" "}
              {formatDisplayDate(returnStr)}
              <span className="text-outline ml-2">
                · {tripDays} {tripDays === 1 ? "night" : "nights"}
              </span>
            </p>
          )}

          <div className="flex flex-wrap items-center gap-3 mt-4">
            <span className="text-[10px] uppercase tracking-widest font-bold text-outline">
              {loading
                ? "Loading..."
                : `${rankedSpots.length} spots ranked by wind + value`}
            </span>
          </div>

          {/* Origin airport — overrides profile.homeAirport for this page.
              Drives the `origin` URL param via useOriginAirport, which is
              what every flight-price lookup on the cards reads from. */}
          <div className="mt-5 max-w-md">
            <label className="text-[10px] uppercase font-bold text-tertiary tracking-wider block mb-1.5">
              Flying from (IATA)
            </label>
            <div className="flex items-center gap-3 px-4 py-3 bg-surface-bright/40 rounded-xl border border-outline-variant/30 focus-within:border-primary/60 transition-colors">
              <span className="material-symbols-outlined text-tertiary text-xl">flight_takeoff</span>
              <input
                type="text"
                placeholder="e.g. AMS, JFK, YUL"
                value={origin}
                onChange={(e) => setOrigin(e.target.value.toUpperCase().slice(0, 3))}
                maxLength={3}
                className="bg-transparent flex-1 text-sm font-medium text-on-surface placeholder:text-outline outline-none uppercase"
              />
              {origin && (
                <button
                  onClick={clearOrigin}
                  className="text-[10px] uppercase tracking-widest font-bold text-on-surface-variant hover:text-primary transition-colors"
                  title="Reset to profile airport"
                >
                  Reset
                </button>
              )}
            </div>
            <p className="text-[10px] text-outline mt-1.5">
              Overrides your profile airport — useful when you&apos;re traveling.
            </p>
          </div>
        </div>

        {/* Sort Filter Bar */}
        <div className="px-6 md:px-12 mb-6">
          <div className="flex flex-col sm:flex-row items-start sm:items-center gap-4">
            <span className="text-[10px] uppercase tracking-widest font-bold text-outline">
              Sort By
            </span>
            <div className="flex flex-wrap gap-2">
              {SORT_OPTIONS.map((opt) => (
                <button
                  key={opt.value}
                  onClick={() => handleSortChange(opt.value)}
                  className={`px-5 py-2.5 rounded-lg text-[10px] font-bold tracking-widest uppercase transition-all flex items-center gap-2 ${
                    sortMode === opt.value
                      ? "border-2 border-primary bg-primary/10 text-primary"
                      : "border border-outline-variant/30 bg-surface-container-highest/20 text-on-surface-variant hover:bg-surface-container-highest/40"
                  }`}
                >
                  <span className="material-symbols-outlined text-sm">
                    {opt.icon}
                  </span>
                  {opt.label}
                </button>
              ))}
            </div>

            {/* Bell-icon alert subscribe — scaffolded, no Supabase yet */}
            <div className="sm:ml-auto">
              <AlertSubscribeButton minStars={4} />
            </div>

            {/* Active filter indicator with one-click Reset */}
            {activeFilterCount > 0 && (
              <div className="flex items-center gap-2 ml-auto">
                <span className="inline-flex items-center gap-1.5 rounded-full bg-primary/10 text-primary border border-primary/30 px-3 py-1.5 text-[11px] font-bold">
                  <span className="size-1.5 rounded-full bg-primary" />
                  {activeFilterCount} active{" "}
                  {activeFilterCount === 1 ? "filter" : "filters"}
                </span>
                <button
                  onClick={() => {
                    // Clear the persisted search-window state too, so the home
                    // search panel doesn't silently reapply old filters later.
                    try {
                      localStorage.removeItem("kite_search_filters");
                    } catch {}
                    router.push("/deals");
                  }}
                  className="text-[11px] font-bold uppercase tracking-wider text-on-surface-variant hover:text-primary transition-colors"
                  title="Clear all filters and show worldwide results"
                >
                  Reset
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Error */}
        {error && (
          <div className="px-6 md:px-12 mb-6">
            <div className="rounded-xl bg-error-container/20 border border-error/30 p-4 text-sm text-error">
              Failed to load wind data. Please try refreshing.
            </div>
          </div>
        )}

        {/* Results */}
        <div className="px-6 md:px-12">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {loading
              ? Array.from({ length: 6 }).map((_, i) => (
                  <SkeletonCard key={i} />
                ))
              : sortedSpots.slice(0, visibleCount).map((ranked, i) => {
                  const k = origin
                    ? routeKey({
                        origin,
                        destination: ranked.spot.nearestAirport,
                        depart: effectiveDepart,
                      })
                    : null;
                  // Map.has is the signal: parent has resolved this route
                  // (price may be FlightPrice or null = unavailable). When
                  // not yet in the Map, leave injectedPrice undefined so
                  // the card runs its own hook as a fallback.
                  const injected = k && liftedPrices.has(k)
                    ? liftedPrices.get(k) ?? null
                    : undefined;
                  return (
                    <SpotDealCard
                      key={ranked.spot.id}
                      ranked={ranked}
                      tripDays={tripDays}
                      rank={i + 1}
                      sortMode={sortMode}
                      origin={origin}
                      depart={effectiveDepart}
                      returnDate={effectiveReturn}
                      maxPriceUsd={maxPriceUsd}
                      injectedPrice={injected}
                      ridePctOverride={
                        ranked.forecast.length > 0
                          ? kiteableHoursPct(ranked.forecast, rideableThreshold)
                          : null
                      }
                    />
                  );
                })}
          </div>

          {!loading && sortedSpots.length > visibleCount && (
            <div className="flex flex-col items-center gap-2 mt-8">
              <button
                onClick={() => setVisibleCount((n) => n + 10)}
                className="px-8 py-3 rounded-xl bg-primary/10 border-2 border-primary text-primary font-bold text-[11px] tracking-widest uppercase hover:bg-primary/20 transition-colors"
              >
                Show 10 more
              </button>
              <span className="text-[10px] uppercase tracking-widest text-outline">
                {visibleCount} of {sortedSpots.length} spots
              </span>
            </div>
          )}

          {!loading && forecastUnavailable && (
            <div className="text-center py-20">
              <span className="material-symbols-outlined text-5xl text-error mb-4 block">
                cloud_off
              </span>
              <p className="text-on-surface text-lg mb-2">
                Forecast service temporarily unavailable.
              </p>
              <p className="text-sm text-on-surface-variant">
                Wind data is offline right now — please try again in a minute
                or two.
              </p>
            </div>
          )}

          {!loading && !forecastUnavailable && rankedSpots.length === 0 && (
            <div className="text-center py-20">
              <span className="material-symbols-outlined text-5xl text-outline mb-4 block">
                cloud_off
              </span>
              <p className="text-on-surface-variant text-lg">
                No wind data available for these dates.
              </p>
            </div>
          )}

          {!loading && rankedSpots.length > 0 && sortedSpots.length === 0 && (
            <div className="text-center py-20">
              <span className="material-symbols-outlined text-5xl text-outline mb-4 block">
                filter_alt_off
              </span>
              <p className="text-on-surface-variant text-lg mb-2">
                No spots match your {activeFilterCount} active{" "}
                {activeFilterCount === 1 ? "filter" : "filters"}.
              </p>
              <p className="text-sm text-outline">
                {destType === "region" && destValue
                  ? `No spots in ${destValue} yet — try a different region, or "Worldwide".`
                  : "Try widening your destination, lowering the minimum wind speed or kite time %, raising the budget, or clearing water / skill requirements."}
              </p>
            </div>
          )}
        </div>
      </main>

      <Footer />
    </>
  );
}
