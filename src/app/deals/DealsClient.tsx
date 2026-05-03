"use client";

import { useEffect, useMemo, useRef, useState } from "react";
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
import { SpotDealCard } from "@/components/spots/spot-deal-card";
import { CITY_AIRPORTS } from "@/lib/city-airports";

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
  // Paginate results: start at 5, "Load more" reveals the next 5.
  const [visibleCount, setVisibleCount] = useState<number>(5);

  const cityParam = searchParams.get("city") || searchParams.get("from") || "";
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

  // Display city for the page heading. Prefer the explicit ?city= param,
  // otherwise derive from the IATA code (YUL → "Montreal") so the hero
  // reads as "Deals from Montreal" instead of falling back to the
  // generic "Best wind deals" title when only the airport is set.
  const city = useMemo(() => {
    if (cityParam) return cityParam;
    if (!origin) return "";
    const match = CITY_AIRPORTS.find(
      (a) => a.iata.toUpperCase() === origin.toUpperCase(),
    );
    return match?.city ?? "";
  }, [cityParam, origin]);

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

  // ---- In-place filter editing ---------------------------------------
  // Build a new URL string from the current params, mutate ONE key, push.
  // Keeps unrelated params (depart/return/origin/etc) intact so changing
  // a filter doesn't blow away the trip context.
  function pushParams(mutator: (params: URLSearchParams) => void) {
    const params = new URLSearchParams(searchParams.toString());
    mutator(params);
    const qs = params.toString();
    router.push(qs ? `/deals?${qs}` : "/deals");
  }

  function setMinWind(value: number | null) {
    pushParams((p) => {
      if (value == null) p.delete("min_wind");
      else p.set("min_wind", String(value));
    });
  }

  function toggleArrayFilter(key: "water" | "skill", value: string) {
    const current = (searchParams.get(key) || "").split(",").filter(Boolean);
    const next = current.includes(value)
      ? current.filter((v) => v !== value)
      : [...current, value];
    pushParams((p) => {
      if (next.length === 0) p.delete(key);
      else p.set(key, next.join(","));
    });
  }

  // Filter popover open state + click-outside to close so the panel
  // dismisses when the user clicks a card or anywhere off the dropdown.
  const [filtersOpen, setFiltersOpen] = useState(false);
  const filtersWrapperRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!filtersOpen) return;
    const onDown = (e: MouseEvent) => {
      if (
        filtersWrapperRef.current &&
        !filtersWrapperRef.current.contains(e.target as Node)
      ) {
        setFiltersOpen(false);
      }
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [filtersOpen]);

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

    // Hide spots with no usable forecast data (fetch failed or beyond 16-day horizon).
    // We no longer strictly filter out sub-floor spots, so the user can always 
    // click 'Load more' to see the remaining spots even if their wind isn't great.
    const filtered = ranked.filter((r) => (r.totalDays ?? 0) > 0);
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

      {/* Page-wide gradient: blue at the top, fading into the surface
          colour as you scroll down. Painted on <main> rather than the
          hero section so there's no seam between the header and the
          cards — the whole page reads as one continuous wash. */}
      <main className="pt-16 pb-16 min-h-screen relative overflow-hidden bg-gradient-to-b from-primary/15 to-surface-dim">
        {/* Decorative glow blobs sit on the page-level layer so they
            still anchor the hero, but they bleed past it into the
            content beneath rather than being clipped at a hard edge. */}
        <div className="absolute -top-32 -left-20 w-[28rem] h-[28rem] bg-primary/15 blur-[120px] rounded-full pointer-events-none" />
        <div className="absolute top-32 -right-20 w-[28rem] h-[28rem] bg-tertiary/10 blur-[140px] rounded-full pointer-events-none" />

        {/* Waving flag ripple effect overlay */}
        <div 
          className="absolute inset-0 pointer-events-none opacity-30 mix-blend-screen animate-ripple"
          style={{
            backgroundImage: `
              repeating-linear-gradient(45deg, transparent, rgba(41,151,255,0.06) 15%, transparent 30%),
              repeating-linear-gradient(-45deg, transparent, rgba(94,92,230,0.04) 20%, transparent 40%)
            `,
            backgroundSize: '200% 200%'
          }}
        />

        {/* Hero — sits on top of the page-wide wash. No own background,
            no border-bottom, so it dissolves into the body instead of
            slamming a horizontal line across the page. */}
        <section className="relative">

          <div className="relative px-6 md:px-12 pt-8 pb-12 max-w-6xl mx-auto w-full">
            {/* Back link sits self-aligned left so it doesn't fight with
                the centered heading below. */}
            <button
              onClick={() => router.back()}
              className="flex items-center gap-1 text-sm text-on-surface-variant hover:text-primary transition-colors mb-6"
            >
              <span className="material-symbols-outlined text-sm">arrow_back</span>
              Back to search
            </button>

            <div className="text-center">
              <h1 className="text-4xl md:text-6xl font-headline font-bold tracking-tighter mb-3">
                {city ? (
                  <>
                    Deals for{" "}
                    <span className="text-primary italic">{city}</span>
                  </>
                ) : (
                  <>
                    Best <span className="text-primary italic">wind deals</span>
                  </>
                )}
              </h1>

              {departStr && returnStr ? (
                <p className="text-on-surface-variant text-base md:text-lg mb-2">
                  {formatDisplayDate(departStr)} — {formatDisplayDate(returnStr)}
                  <span className="text-outline ml-2">
                    · {tripDays} {tripDays === 1 ? "night" : "nights"}
                  </span>
                </p>
              ) : null}

              <p className="text-[10px] uppercase tracking-widest font-bold text-outline mb-7">
                {loading
                  ? "Loading…"
                  : `${rankedSpots.length} spots ranked by wind + value`}
              </p>

              {/* Centered search-style airport input. White-ish surface
                  + larger touch target make it read as the primary
                  control on the page. Drives `origin` via useOriginAirport,
                  which feeds every flight-price call on the cards. */}
              <div className="max-w-md mx-auto">
                <div className="flex items-center gap-3 px-5 py-4 bg-surface-container-high rounded-2xl border border-outline-variant/40 focus-within:border-primary shadow-lg shadow-primary/5 transition-colors">
                  <span className="material-symbols-outlined text-primary">flight_takeoff</span>
                  <div className="flex-1 text-left min-w-0">
                    <span className="block text-[9px] uppercase font-bold text-tertiary tracking-widest leading-none">
                      Flying from
                    </span>
                    <input
                      type="text"
                      placeholder="e.g. AMS, JFK, YUL"
                      value={origin}
                      onChange={(e) => setOrigin(e.target.value.toUpperCase().slice(0, 3))}
                      maxLength={3}
                      className="bg-transparent w-full text-base font-bold text-on-surface placeholder:text-outline/60 outline-none uppercase tracking-widest mt-0.5"
                    />
                  </div>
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
                <p className="text-[10px] text-outline mt-2">
                  Overrides your profile airport — useful when you&apos;re traveling.
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* Sort + Filters row — single row containing sort modes + an
            interactive Filters popover. The "Get notified" button moved
            out (will become a global popup later); active filters are
            now editable in-place via the popover instead of read-only. */}
        <div className="px-6 md:px-12 my-8 max-w-6xl mx-auto w-full">
          <div className="flex flex-wrap items-center justify-between gap-y-3 gap-x-4">
            <div className="flex items-center gap-3 flex-wrap">
              <span className="text-[10px] uppercase tracking-widest font-bold text-outline">
                Sort By
              </span>
              <div className="flex flex-wrap gap-2">
                {SORT_OPTIONS.map((opt) => (
                  <button
                    key={opt.value}
                    onClick={() => handleSortChange(opt.value)}
                    className={`px-4 py-2 rounded-lg text-[10px] font-bold tracking-widest uppercase transition-all flex items-center gap-1.5 ${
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
            </div>

            {/* Filters trigger + popover. Active count lives on the
                button itself — no separate read-only badge. */}
            <div className="relative" ref={filtersWrapperRef}>
              <button
                type="button"
                onClick={() => setFiltersOpen((v) => !v)}
                className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-[10px] font-bold tracking-widest uppercase transition-all border ${
                  activeFilterCount > 0
                    ? "border-2 border-primary bg-primary/10 text-primary"
                    : "border-outline-variant/30 bg-surface-container-highest/20 text-on-surface-variant hover:bg-surface-container-highest/40"
                }`}
                aria-expanded={filtersOpen}
                aria-haspopup="dialog"
              >
                <span className="material-symbols-outlined text-sm">tune</span>
                Filters
                {activeFilterCount > 0 && (
                  <span className="inline-flex items-center justify-center min-w-[18px] h-[18px] px-1.5 rounded-full bg-primary text-on-primary text-[10px] font-bold">
                    {activeFilterCount}
                  </span>
                )}
                <span
                  className={`material-symbols-outlined text-sm transition-transform ${
                    filtersOpen ? "rotate-180" : ""
                  }`}
                >
                  expand_more
                </span>
              </button>

              {filtersOpen && (
                <div
                  role="dialog"
                  aria-label="Adjust filters"
                  className="absolute right-0 top-[calc(100%+8px)] z-30 w-80 max-w-[calc(100vw-2rem)] rounded-2xl bg-surface-container-high border border-outline-variant/30 shadow-2xl p-5 flex flex-col gap-5"
                >
                  {/* Min wind — chip group keeps it tappable on mobile.
                      Each chip pushes a fresh URL with the new value;
                      "Any" clears the param. */}
                  <FilterGroup label="Minimum wind">
                    {[
                      { label: "Any", value: null },
                      { label: "12+ kts", value: 12 },
                      { label: "15+ kts", value: 15 },
                      { label: "18+ kts", value: 18 },
                      { label: "20+ kts", value: 20 },
                    ].map(({ label, value }) => {
                      const active = (minWind ?? null) === value;
                      return (
                        <FilterChip
                          key={label}
                          active={active}
                          onClick={() => setMinWind(value)}
                        >
                          {label}
                        </FilterChip>
                      );
                    })}
                  </FilterGroup>

                  <FilterGroup label="Water type">
                    {(["flat", "chop", "wave"] as const).map((cond) => (
                      <FilterChip
                        key={cond}
                        active={waterConditions.includes(cond)}
                        onClick={() => toggleArrayFilter("water", cond)}
                      >
                        {cond.charAt(0).toUpperCase() + cond.slice(1)}
                      </FilterChip>
                    ))}
                  </FilterGroup>

                  <FilterGroup label="Skill level">
                    {(["beginner", "intermediate", "advanced"] as const).map(
                      (lvl) => (
                        <FilterChip
                          key={lvl}
                          active={skillLevels.includes(lvl)}
                          onClick={() => toggleArrayFilter("skill", lvl)}
                        >
                          {lvl.charAt(0).toUpperCase() + lvl.slice(1)}
                        </FilterChip>
                      ),
                    )}
                  </FilterGroup>

                  {activeFilterCount > 0 && (
                    <button
                      onClick={() => {
                        try {
                          localStorage.removeItem("kite_search_filters");
                        } catch {}
                        // Preserve origin/dates/etc, drop only filters.
                        pushParams((p) => {
                          p.delete("min_wind");
                          p.delete("min_ride");
                          p.delete("max_price");
                          p.delete("water");
                          p.delete("skill");
                          p.delete("dest_type");
                          p.delete("dest");
                        });
                      }}
                      className="self-end text-[11px] font-bold uppercase tracking-wider text-on-surface-variant hover:text-primary transition-colors"
                    >
                      Clear all
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Error */}
        {error && (
          <div className="px-6 md:px-12 mb-6 max-w-6xl mx-auto w-full">
            <div className="rounded-xl bg-error-container/20 border border-error/30 p-4 text-sm text-error">
              Failed to load wind data. Please try refreshing.
            </div>
          </div>
        )}

        {/* Results — single column at every breakpoint. Two columns on
            wide screens forced the eye to ping-pong; one column reads
            top-to-bottom and gives each card more visual weight. */}
        <div className="px-6 md:px-12 max-w-6xl mx-auto w-full">
          <div className="grid grid-cols-1 gap-4">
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
                onClick={() => setVisibleCount((n) => n + 5)}
                className="px-8 py-3 rounded-xl bg-primary/10 border-2 border-primary text-primary font-bold text-[11px] tracking-widest uppercase hover:bg-primary/20 transition-colors flex items-center gap-2"
              >
                <span className="material-symbols-outlined text-base">expand_more</span>
                Load more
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

// Compact filter group block — uppercase label + a flex row of chips.
function FilterGroup({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex flex-col gap-2">
      <span className="text-[10px] uppercase tracking-widest font-bold text-on-surface-variant">
        {label}
      </span>
      <div className="flex flex-wrap gap-2">{children}</div>
    </div>
  );
}

// Single filter chip with active/inactive states. Same visual language
// as the Sort By buttons so the popover feels native to the row above.
function FilterChip({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`px-3 py-1.5 rounded-lg text-[11px] font-bold tracking-wider transition-all ${
        active
          ? "border-2 border-primary bg-primary/10 text-primary"
          : "border border-outline-variant/30 bg-surface-container-highest/30 text-on-surface-variant hover:bg-surface-container-highest/60"
      }`}
    >
      {children}
    </button>
  );
}
