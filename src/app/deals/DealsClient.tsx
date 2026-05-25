"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams, useRouter } from "next/navigation";
import { KiteSpot, RankedSpot, WaterCondition, SkillLevel, HourlyWind } from "@/types";
import {
  rankSpotsForWindow,
  rankSpotsByClimatology,
  calculateRoiScore,
  calculateWindValueScore,
  kiteableHoursPct,
} from "@/lib/scoring";
import { regionForCountry } from "@/lib/regions";
import { curatedSpots } from "@/lib/curated-spots";
import { useSportMode } from "@/components/providers/sport-mode-provider";
import { useWindData, useWindDataPrefetch } from "@/hooks/useWindData";
import { useGeolocation } from "@/hooks/useGeolocation";
import { useOriginAirport } from "@/hooks/useOriginAirport";
import { useFlightPricesBatch, routeKey, type PriceRoute } from "@/hooks/useFlightPricesBatch";
import { TopNav } from "@/components/layout/top-nav";
import { Footer } from "@/components/layout/footer";
import { DestinationCard } from "@/components/destinations/destination-card";
import {
  aggregateSpotsByDestination,
  representativeAirport,
} from "@/lib/destinations";
import { CITY_AIRPORTS } from "@/lib/city-airports";
import { AirportAutocomplete } from "@/components/ui/airport-autocomplete";
import { KiteSizeNudge } from "@/components/deals/kite-size-nudge";
import {
  PriceRegistryProvider,
  usePriceRegistry,
} from "@/contexts/price-registry";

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

// Two-tier wind fetching:
//  - Tier 1 (visible): live wind for the spots currently rendered (visibleCount)
//  - Tier 2 (prefetch): background-fetched wind for the next climatology-ranked
//    spots up to PREFETCH_LIMIT, so sort modes (Wind Only / Wind Value) can
//    surface a hidden champion before the user clicks Load more.
// PREFETCH_LIMIT caps at 150 to stay inside Open-Meteo's 10k/day free per-IP
// limit at realistic traffic (~60 sessions/day). Tunable — drop if we hit the
// ceiling, or raise once we move to the centrally-fetched wind pipeline (v2.0).
const PREFETCH_LIMIT = 150;
const PAGINATION_STRIDE = 10;
// Pool selection floor: spots below these thresholds are guaranteed off-season
// for the trip month — not worth a live-forecast fetch. Replaces the old
// slot-cap that left global-discovery spots (Cancun, Tarifa, Brazil, Cape
// Verde) out of the pool from origins like Montreal in May.
// MIN_CLIMATOLOGY_HOURS: primary — 5-yr Open-Meteo kiteable-hours data.
//   2 h/day = the kite minimum at this scale; should become per-sport in v2.0.
// MIN_CLIMATOLOGY_KTS: fallback for the ~44 spots not yet enriched from the
//   5-yr scrape (still carry only the legacy meanWindKtsByMonth value).
const MIN_CLIMATOLOGY_HOURS = 2;  // hours/day
const MIN_CLIMATOLOGY_KTS = 15;   // kts (legacy fallback)

export function DealsClient(props: DealsClientProps) {
  return (
    <PriceRegistryProvider>
      <DealsClientInner {...props} />
    </PriceRegistryProvider>
  );
}

function DealsClientInner({ spots }: DealsClientProps) {
  const searchParams = useSearchParams();
  const router = useRouter();
  const { location } = useGeolocation();
  const { sportMode } = useSportMode();
  const { origin, setOrigin, clearOrigin } = useOriginAirport();
  const [sortMode, setSortMode] = useState<SortMode>("windValue");
  // Paginate results: start at PAGINATION_STRIDE, "Load more" reveals the
  // next stride. Wind data for the visible set is fetched eagerly; wind for
  // climatology-ranked spots up to PREFETCH_LIMIT is fetched in the
  // background so sort modes can surface hidden champions.
  const [visibleCount, setVisibleCount] = useState<number>(PAGINATION_STRIDE);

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

    // Drop dead-air spots entirely (0 kiteable days in the forecast window
     // OR 0 avg wind). These were previously ranked at the bottom with a
     // sad "only 0 of 14 days" line; per user feedback that's noise, not
     // information — if no rideable wind exists, don't show the card.
    // Skipping when forecast is empty (data not yet loaded or beyond the
    // 16-day horizon) so we don't hide everything during a cold cache.
    if (ranked.forecast.length > 0) {
      if (ranked.kiteableDaysPct === 0 || ranked.avgWindSpeedKts === 0) {
        return false;
      }
    }

    // Min wind hard filter: if the spot's peak wind across the window doesn't
    // reach the user's minimum, hide it. Without this, "Min 20 kts" was a
    // soft threshold for the kiteable-hours math only — a spot with peak 8 kt
    // would still show, just with low kiteable %. Users expect the filter to
    // mean "don't even show me lights-out spots." Skip when forecast empty
    // (climatology mode / not-yet-loaded) to avoid hiding everything.
    if (minWind != null && ranked.forecast.length > 0) {
      if (ranked.peakWindSpeedKts < minWind) return false;
    }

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

  // Memoize Date objects so they're stable across renders — without this,
  // tripWindow's deps change every render and downstream useMemos rebuild.
  const departDate = useMemo(
    () => (departStr ? new Date(departStr) : null),
    [departStr]
  );
  const returnDate = useMemo(
    () => (returnStr ? new Date(returnStr) : null),
    [returnStr]
  );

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
  //   flex mode   → [today+30, today+30+trip_len]
  //   neither     → [today+30, today+37]  (1-week trip 30 days out)
  // The +30 day default depart is a deliberate match for Duffel inventory:
  // live-token coverage is thin within ~14 days for many thin-route
  // destinations (e.g. YUL→BON returns no_results at +3/+7/+14 but works
  // at +30/+60/+90). 30 days also matches typical kite-trip planning
  // lead time. Users who want sooner can override via the date picker.
  //
  // Side effect: in default mode, tripWindow.start > forecast horizon
  // (14 days), so the page switches to climatology ranking (historical
  // wind averages for the trip month). That's the right signal for a
  // 30-day-out trip — live forecasts don't extend that far anyway.
  const FLEX_DEFAULT_DEPART_DAYS = 30;
  const FLEX_DEFAULT_TRIP_LEN = 7;
  // Earliest sensible wind-forecast start. Decoupled from the trip default
  // because the wind window MUST stay grounded in the live-forecast horizon
  // (today + ~14 days max). Bumping it in lockstep with FLEX_DEFAULT_DEPART_DAYS
  // would invert the window (start>end) and zero out every spot.
  const WIND_FORECAST_START_DAYS = 3;
  // tripWindow = the FLIGHT window. Drives flight-price lookups and the
  // climatology month. In flex mode it's a trip_len-day stretch starting
  // today+30 (matches Duffel inventory horizon + typical planning lead time).
  // In fixed mode it's the user's chosen dates.
  const tripWindow = useMemo(() => {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    if (departDate && returnDate) {
      return { start: departDate, end: returnDate };
    }
    const start = new Date(today);
    start.setDate(start.getDate() + FLEX_DEFAULT_DEPART_DAYS);
    const tripLenParam = searchParams.get("trip_len");
    const days = tripLenParam ? Math.max(1, Number(tripLenParam)) : FLEX_DEFAULT_TRIP_LEN;
    const end = new Date(start);
    end.setDate(end.getDate() + days);
    return { start, end };
  }, [departDate, returnDate, searchParams]);

  // windWindow = the WIND-RANKING window. In FIXED mode this matches
  // tripWindow (user picked specific dates → rank wind for those dates).
  // In FLEX mode we widen to the full live-forecast horizon (today+3 → today+15)
  // so the kiter sees "is this spot windy anywhere in the next 2 weeks?"
  // not "is this spot windy in a specific 3-day lull I happened to land on?".
  // Note: with the 30-day flight default the page enters climatology mode
  // (see beyondHorizonInfo below) and this window is unused — but kept
  // consistent for any code path that needs a live-forecast horizon.
  const windWindow = useMemo(() => {
    if (departDate && returnDate) {
      return { start: departDate, end: returnDate };
    }
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const start = new Date(today);
    start.setDate(start.getDate() + WIND_FORECAST_START_DAYS);
    const end = new Date(today);
    end.setDate(end.getDate() + 15); // up to forecast horizon (16-day API minus 1 for safety)
    return { start, end };
  }, [departDate, returnDate]);

  // Open-Meteo gives 16 days but we request `forecast_days=14` (wind-api.ts)
  // because reliability tapers off after ~14. The horizon check MUST match
  // what we actually fetch — using 16 here meant dates picked 15–16 days
  // out were classified as "within horizon" but live data didn't cover
  // them, so every spot got 0 totalDays and the page rendered "Forecast
  // service temporarily unavailable" instead of falling back to climatology.
  const FORECAST_HORIZON_DAYS = 14;
  const beyondHorizonInfo = useMemo(() => {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const horizonEnd = new Date(today);
    horizonEnd.setDate(horizonEnd.getDate() + FORECAST_HORIZON_DAYS);
    return {
      beyond: tripWindow.start > horizonEnd,
      horizonEnd,
      daysOut: Math.round(
        (tripWindow.start.getTime() - today.getTime()) / (1000 * 60 * 60 * 24),
      ),
    };
  }, [tripWindow]);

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
  // Full filter set — total spots matching the user's hard filters. Distinct
  // from the (size-capped) liveCandidates pool that actually gets clustered
  // and forecast-fetched. We compare visibleCount against this so the Load
  // more button stays clickable through every spot in the filter set, not
  // just the first PREFETCH_LIMIT-worth.
  const filteredSpots = useMemo(() => {
    const curated = curatedSpots(spots);
    return curated.filter((spot) => {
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
  }, [spots, destType, destValue, waterConditions, skillLevels]);

  const liveCandidates = useMemo(() => {
    const filtered = filteredSpots;
    const month = tripWindow.start.getMonth() + 1;
    const monthIdx = month - 1;
    // Pool selection: climatology floor (quality gate) first, so the pool
    // expresses "spots that could plausibly be windy this month" instead of
    // "top N by historical wind". Then sort by climatology so the strongest
    // historical candidates fetch first into Tier 1 / Tier 2. Then cap at
    // PREFETCH_LIMIT to bound parallel fetches.
    // Prefers 5-yr kiteableHoursByMonth (hours/day) when available; falls
    // back to legacy meanWindKtsByMonth for spots not yet enriched from the
    // scrape. Both gate on "is this spot plausibly kiteable this month?"
    const climatologyEligible = filtered.filter((s) => {
      const hours = s.kiteableHoursByMonth?.[monthIdx];
      if (typeof hours === "number") return hours >= MIN_CLIMATOLOGY_HOURS;
      const kts = s.meanWindKtsByMonth?.[monthIdx];
      return typeof kts === "number" && kts >= MIN_CLIMATOLOGY_KTS;
    });
    const climatologyRanked = rankSpotsByClimatology(climatologyEligible, month, sportMode);
    // Off-season / data-missing spots: append after the climatology cluster
    // so a kiter who keeps clicking Load more can paginate through every
    // spot in their filter set — not just the in-season ones. The eligible
    // cluster still surfaces first (best wind for the month), so this is
    // additive: it only affects ranks past the in-season tail.
    const eligibleIds = new Set(climatologyEligible.map((s) => s.id));
    const offSeason = filtered.filter((s) => !eligibleIds.has(s.id));
    const allRanked = [...climatologyRanked, ...offSeason];
    const poolSize = Math.max(visibleCount, PREFETCH_LIMIT);
    return allRanked.slice(0, poolSize);
  }, [filteredSpots, tripWindow, sportMode, visibleCount]);

  const candidateIds = useMemo(
    () => liveCandidates.map((s) => s.id),
    [liveCandidates],
  );

  // Tier 1 (visible): eager fetch for the spots actually being rendered.
  const visibleIds = useMemo(
    () => candidateIds.slice(0, visibleCount),
    [candidateIds, visibleCount],
  );
  // Tier 2 (prefetch): idle-priority fetch for climatology-ranked spots
  // beyond what's visible, up to PREFETCH_LIMIT. Empty once the user has
  // paginated past the prefetch ceiling.
  const prefetchIds = useMemo(
    () =>
      visibleCount >= PREFETCH_LIMIT
        ? []
        : candidateIds.slice(visibleCount, PREFETCH_LIMIT),
    [candidateIds, visibleCount],
  );

  const { forecasts: visibleForecasts, loading, error } = useWindData(visibleIds);
  const { forecasts: prefetchForecasts } = useWindDataPrefetch(prefetchIds);

  // Merge both tiers so the ranker sees one map. Cache layer in wind-api
  // already dedupes, but merging on the consumer side keeps the rank logic
  // unchanged regardless of how the data was fetched.
  const forecasts = useMemo<Map<string, HourlyWind[]> | null>(() => {
    if (!visibleForecasts && !prefetchForecasts) return null;
    const merged = new Map<string, HourlyWind[]>();
    if (visibleForecasts) for (const [k, v] of visibleForecasts) merged.set(k, v);
    if (prefetchForecasts) for (const [k, v] of prefetchForecasts) merged.set(k, v);
    return merged;
  }, [visibleForecasts, prefetchForecasts]);

  const { rankedSpots, forecastUnavailable } = useMemo(() => {
    if (!forecasts) return { rankedSpots: [] as RankedSpot[], forecastUnavailable: false };

    const ranked = rankSpotsForWindow(
      liveCandidates,
      forecasts,
      windWindow.start,
      windWindow.end,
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
  }, [liveCandidates, forecasts, windWindow, location, rideableThreshold]);

  // Climatology fallback for trips past the 16-day live-forecast horizon.
  // Synthesizes a RankedSpot[] from each spot's `kiteableHoursByMonth` array
  // (10-year historical hours/day with wind ≥ 15 kt, 0-24 scale).
  //
  // Two derived values per spot:
  //   - windScore: keep as hoursPerDay (relative ranking, sort-only).
  //   - kiteableDaysPct: convert to a 0-100 percentage using a 10-hour
  //     "kiteable daylight window" as the denominator (matches the
  //     refresh_climatology_from_ts.py script's daytime hour filter:
  //     hour >= 8 && hour <= 18, capped). Trade-wind spots that blow
  //     all 10 daylight hours → 100%. Spots with marginal afternoon
  //     thermals → ~30-60%. Caps at 100 for spots that overshoot
  //     (e.g., the UTC-vs-local-time bug in the upstream script can
  //     produce >10 in rare cases).
  const climatologySpots = useMemo<RankedSpot[]>(() => {
    if (!beyondHorizonInfo.beyond) return [];
    const idx = tripWindow.start.getMonth();
    const DAYLIGHT_KITE_HOURS = 10;
    return liveCandidates
      .map((spot) => {
        const hoursPerDay = spot.kiteableHoursByMonth?.[idx] ?? 0;
        const pctOfDay = Math.min(100, (hoursPerDay / DAYLIGHT_KITE_HOURS) * 100);
        return {
          spot,
          windScore: hoursPerDay,
          proximityScore: 0,
          compositeScore: hoursPerDay,
          avgWindSpeedKts: 0,
          peakWindSpeedKts: 0,
          dominantDirection: 0,
          forecast: [] as HourlyWind[],
          totalDays: 0,
          kiteableDays: 0,
          kiteableDaysPct: pctOfDay,
        };
      })
      .filter((r) => r.windScore > 0);
  }, [beyondHorizonInfo.beyond, liveCandidates, tripWindow]);

  // Countries with effectively no international commercial air service
  // from any of our user origins. These spots stay visible on /deals so
  // the wind data is still discoverable, but they sink to the BOTTOM of
  // the windValue / windOnly sort regardless of climatology score — so
  // users don't see a 5★ Adicora card with a dead "Find on Skyscanner"
  // CTA as the top result. Re-add when commercial service resumes.
  const UNREACHABLE_DEAL_COUNTRIES: ReadonlySet<string> = new Set([
    "Venezuela",
  ]);

  // Active spot list: live-ranked when forecasts cover the trip; climatology
  // when the trip is beyond the live horizon.
  const usingClimatology = beyondHorizonInfo.beyond && climatologySpots.length > 0;
  const activeSpots = usingClimatology ? climatologySpots : rankedSpots;

  // Lift flight prices up to the parent so we can sort Best Price by them.
  // Cards still call useFlightPriceAnalysis individually for quartiles, but
  // their useFlightPrice call short-circuits when an injected price is passed.
  // Flight prices fetch for the visible slice only — provider quota
  // (Duffel/SerpAPI) is real money and we shouldn't pay for routes the user
  // can't see.
  //
  // priceRoutes is driven by an effect (below sortedSpots) that mirrors the
  // *actually visible* slice (sortedSpots.slice). Using activeSpots here
  // missed cards that filters/sort modes promoted into view from rank >N,
  // leaving them to fall back to per-card useFlightPrice — which contended
  // with the batch for the 120/min rate limit and silently rendered "—" on
  // 429s. State + effect breaks the sortedSpots ↔ liftedPrices TDZ cycle.
  const [priceRoutes, setPriceRoutes] = useState<PriceRoute[]>([]);
  const { prices: liftedPrices } = useFlightPricesBatch(priceRoutes);

  // PriceRegistry subscription: per-card useFlightPrice calls (in DestinationCard)
  // broadcast their resolved prices here, giving the parent visibility into
  // prices that the batch hasn't fetched yet (e.g. cards beyond the initial
  // visible slice). The bestPrice sort comparator reads this map. Cards
  // register under destination.id (not spot.id) so destination-level sorts
  // see one canonical price per cluster.
  const priceMap = usePriceRegistry();

  // OBS-02: log top-3 Wind Value stars on every wind data load.
  // Note: at this point liftedPrices may not have arrived yet, so the ROI
  // score will fall back to 0★ until prices resolve. Logged here for the
  // before/after comparison; sort below re-computes once prices arrive.
  useEffect(() => {
    if (rankedSpots.length === 0) return;
    const top3 = rankedSpots.slice(0, 3);
    top3.forEach((s, i) => {
      const ridePct =
        s.forecast.length > 0 ? kiteableHoursPct(s.forecast, rideableThreshold) : 0;
      const score = calculateRoiScore({ ridingTimePct: ridePct, flightCost: null });
      console.log(
        `[deals][OBS-02] rank=${i + 1} spot=${s.spot.name} windScore=${s.windScore} ridePct=${ridePct} windValueStars=${score.stars}`
      );
    });
  }, [rankedSpots, rideableThreshold]);

  // Riding-time % per spot — single source of truth for both the sort and
  // the per-card `ridePctOverride`. Without this hoist, the sort blended
  // climatology+live in FLEX mode while the card displayed live-only, so
  // the sort and the displayed stars disagreed and the visible list jumped
  // (e.g. 2.6★ → 3.1★ → 2.7★) instead of monotonically decreasing.
  //
  // Three modes:
  //   - climatology fallback (no live forecast): use synthesized kiteableDaysPct.
  //   - FIXED-dates mode with live data: use live forecast directly. User
  //     picked specific dates, we score those dates.
  //   - FLEX mode with live data: blend 60% climatology + 40% live. Keeps
  //     reliably-windy spots (Tarifa, Cumbuco, Cape Town) on top even when
  //     the live 14-day window happens to be a temporary lull at that spot.
  //     "Flex" means "I'm flexible, find me what's RELIABLY good" — not
  //     "rank these by a 14-day sample that might be unusually calm."
  const ridePctOf = useCallback((s: RankedSpot): number => {
    if (s.forecast.length === 0) return s.kiteableDaysPct ?? 0;
    const live = kiteableHoursPct(s.forecast, rideableThreshold);
    const isFlexMode = !departDate || !returnDate;
    if (!isFlexMode) return live;
    const climatologyPct = s.spot.kiteableHoursByMonth?.[tripWindow.start.getMonth()] ?? 0;
    return climatologyPct * 0.6 + live * 0.4;
  }, [departDate, returnDate, tripWindow, rideableThreshold]);

  // Sort based on selected mode. Wind Value uses ROI = ridingPct / price,
  // so it depends on liftedPrices being populated. Spots whose price hasn't
  // resolved get raw=null and sink to the bottom — same fallback as Best
  // Price.
  const sortedSpots = useMemo(() => {
    const list = activeSpots.filter(matchesFilters);
    const priceOfSpot = (s: RankedSpot): number | null => {
      if (!origin) return null;
      // Read from PriceRegistry (canonical source — every card registers its
      // displayed price via useRegisterPrice). DestinationCard keys prices by
      // destination.id (not spot.id) since v2.0 Phase 03.3 — look up by
      // destinationId first, fall back to spot.id for any legacy/unclustered
      // spot. Without this lookup, sort always saw `null` here and treated
      // every spot as "no price", sinking all of them to proximity tie-break
      // and silently breaking the visible windValue / bestPrice ordering.
      const key = s.spot.destinationId ?? s.spot.id;
      const v = priceMap.get(key);
      return typeof v === "number" ? v : null;
    };
    // Mirrors DestinationCard's windValue computation exactly: if a price
    // is loaded → ROI stars (ridingPct / flightCost); if not → wind-only
    // stars (no flight-cost penalty). This means a 5★ wind-only spot
    // (Adicora, no price yet) sorts above a 3★ ROI spot (expensive
    // flight). When the price loads, the spot re-ranks naturally on
    // next render.
    const windValueOf = (s: RankedSpot): { stars: number; tiebreak: number } => {
      const price = priceOfSpot(s);
      if (price != null) {
        const roi = calculateRoiScore({ ridingTimePct: ridePctOf(s), flightCost: price });
        return { stars: roi.stars, tiebreak: roi.raw ?? 0 };
      }
      const wo = calculateWindValueScore({
        avgWindKts: s.avgWindSpeedKts,
        rideableHoursPct: ridePctOf(s),
        kiteableDaysPct: s.kiteableDaysPct,
      });
      return { stars: wo.stars, tiebreak: 0 };
    };

    // Pre-comparator: spots in countries without viable commercial routing
    // (UNREACHABLE_DEAL_COUNTRIES — e.g., Venezuela) sink below all
    // reachable spots regardless of their wind score. Users still find them
    // by scrolling, but they don't dominate the top of the page with dead
    // "Find on Skyscanner" CTAs.
    const reachabilityCompare = (a: RankedSpot, b: RankedSpot): number => {
      const au = UNREACHABLE_DEAL_COUNTRIES.has(a.spot.country);
      const bu = UNREACHABLE_DEAL_COUNTRIES.has(b.spot.country);
      if (au !== bu) return au ? 1 : -1;
      return 0;
    };

    switch (sortMode) {
      case "windOnly":
        // Sort by the metric displayed on the Wind tile: kiteable-hours %
        // (riding time at >= rideableThreshold). Avg speed is misleading
        // here — a spot averaging 12 kts can have lower riding-time % than
        // one averaging 11 kts that spikes above the threshold on more
        // hours. Tiebreaks: peak wind, then avg wind, then climatology score.
        return list.sort((a, b) => {
          const r = reachabilityCompare(a, b);
          if (r !== 0) return r;
          const aPct = ridePctOf(a);
          const bPct = ridePctOf(b);
          if (aPct !== bPct) return bPct - aPct;
          if (Math.abs(b.peakWindSpeedKts - a.peakWindSpeedKts) > 0.5) {
            return b.peakWindSpeedKts - a.peakWindSpeedKts;
          }
          if (b.avgWindSpeedKts !== a.avgWindSpeedKts) {
            return b.avgWindSpeedKts - a.avgWindSpeedKts;
          }
          return b.windScore - a.windScore;
        });
      case "bestPrice": {
        // RANK-01/02/05: sort by loaded price ascending.
        // Reads from the PriceRegistry, which receives prices from every
        // per-card useFlightPrice call (broadcasting their resolved prices
        // here via useRegisterPrice). Unresolved prices (undefined) and
        // unavailable (null) sink to bottom via Number.POSITIVE_INFINITY.
        // Key by destinationId first to match how DestinationCard registers
        // (v2.0 Phase 03.3) — keying on spot.id alone always missed the
        // registry for clustered destinations, silently degrading bestPrice
        // mode to a wind-score tie-break.
        const priceOf = (s: RankedSpot): number => {
          const key = s.spot.destinationId ?? s.spot.id;
          const v = priceMap.get(key);
          return typeof v === "number" ? v : Number.POSITIVE_INFINITY;
        };
        return list.sort((a, b) => {
          const pa = priceOf(a);
          const pb = priceOf(b);
          if (pa === pb) return b.windScore - a.windScore; // tie-break on wind
          return pa - pb;
        });
      }
      case "windValue":
      default:
        // Two-tier sort:
        //   Tier 1: destinations with a real price OR price still loading
        //   Tier 2: destinations with confirmed-unavailable prices (Duffel
        //           api_error / no_results — e.g. niche regional airports
        //           like Marsa Alam RMF, Malindi MYD that Duffel can't quote)
        // Within each tier, sort by windValue stars (matching the displayed
        // chip), then ROI tiebreak, then proximity. This stops 5★ wind-only
        // destinations with no flight inventory from outranking 3★ priced
        // destinations the user can actually book — the exact failure mode
        // surfaced when Egypt/Kenya ranked above Aruba/Bonaire from YUL.
        // Pending prices (priceMap.get() === undefined) stay in Tier 1 so
        // the page doesn't shuffle dramatically as prices resolve.
        const isUnavailable = (s: RankedSpot): boolean => {
          if (!origin) return false;
          const key = s.spot.destinationId ?? s.spot.id;
          return priceMap.get(key) === null;
        };
        return list.sort((a, b) => {
          const r = reachabilityCompare(a, b);
          if (r !== 0) return r;
          const aUnavail = isUnavailable(a);
          const bUnavail = isUnavailable(b);
          if (aUnavail !== bUnavail) return aUnavail ? 1 : -1;
          const va = windValueOf(a);
          const vb = windValueOf(b);
          if (va.stars !== vb.stars) return vb.stars - va.stars;
          if (va.tiebreak !== vb.tiebreak) return vb.tiebreak - va.tiebreak;
          return b.proximityScore - a.proximityScore;
        });
    }
    // matchesFilters closes over searchParams-derived values (destType,
    // destValue, etc.); listing them all would bloat the deps list. The
    // searchParams ref is stable per navigation so referencing it is enough
    // to re-sort when filters change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeSpots, sortMode, ridePctOf, liftedPrices, origin, priceMap]);

  // Phase 03.3: aggregate per-spot ranking into per-destination cards.
  // Aggregation preserves sortedSpots order via .best (the strongest
  // constituent), then re-sort by destination-level signals for Best
  // Price (price registered under destination.id, not spot.id).
  const sortedDestinations = useMemo(() => {
    const aggregated = aggregateSpotsByDestination(sortedSpots);
    const list = [...aggregated];
    if (sortMode === "bestPrice") {
      return list.sort((a, b) => {
        const pa = priceMap.get(a.destination.id);
        const pb = priceMap.get(b.destination.id);
        const av = typeof pa === "number" ? pa : Number.POSITIVE_INFINITY;
        const bv = typeof pb === "number" ? pb : Number.POSITIVE_INFINITY;
        if (av === bv) return b.best.windScore - a.best.windScore;
        return av - bv;
      });
    }
    // windValue / windOnly: aggregated already follows sortedSpots order
    // via .best, which inherits the user-selected sort. No re-sort needed.
    return list;
  }, [sortedSpots, sortMode, priceMap]);

  // Distinct destination count used for the header "X destinations ranked"
  // copy below. Reads from sortedSpots instead of sortedDestinations because
  // we want the count before pagination/filter slicing.
  const totalDestinationCount = useMemo(() => {
    const set = new Set<string>();
    for (const r of activeSpots) {
      if (r.spot.destinationId) set.add(r.spot.destinationId);
    }
    return set.size;
  }, [activeSpots]);

  // Reset pagination when filters or sort change — otherwise a user who
  // scrolled deep on a big list silently keeps that many showing after a
  // new search.
  useEffect(() => {
    setVisibleCount(PAGINATION_STRIDE);
  }, [sortedDestinations.length, sortMode]);

  // Drive priceRoutes from the *visible* slice of sortedSpots so cards
  // promoted into view by filters or by bestPrice/windValue sort shifts get
  // their flight prices batched (instead of falling back to per-card hooks
  // that quietly 429 and render "—"). The destination-set short-circuit
  // skips updates when only the order changes (typical for sort modes that
  // shuffle as prices stream in) — useFlightPricesBatch's sig is
  // order-sensitive, so without this every shuffle would re-fetch the
  // already-batched routes.
  useEffect(() => {
    if (!origin) {
      setPriceRoutes((prev) => (prev.length === 0 ? prev : []));
      return;
    }
    // Fetch prices for at least 30 destinations upfront so bestPrice + windValue
    // sort have enough non-null prices to rank meaningfully. Phase 03.3 keys
    // routes by representativeAirport (the destination's commercial hub)
    // instead of per-spot nearestAirport, which collapses duplicates (Aruba
    // was previously fetching FUE twice for two spots clustered to AUA).
    const BATCH_FLOOR = 30;
    const next: PriceRoute[] = sortedDestinations
      .slice(0, Math.max(visibleCount, BATCH_FLOOR))
      .map((r) => ({
        origin,
        destination: representativeAirport(r.destination),
        depart: effectiveDepart,
        returnDate: effectiveReturn,
      }))
      .sort((a, b) => a.destination.localeCompare(b.destination));
    setPriceRoutes((prev) => {
      if (prev.length !== next.length) return next;
      for (let i = 0; i < next.length; i++) {
        const a = prev[i];
        const b = next[i];
        if (
          a.origin !== b.origin ||
          a.destination !== b.destination ||
          a.depart !== b.depart ||
          a.returnDate !== b.returnDate
        ) {
          return next;
        }
      }
      return prev;
    });
  }, [sortedDestinations, origin, effectiveDepart, effectiveReturn, visibleCount]);

  return (
    <>
      <TopNav />

      <main className="pt-16 pb-16 min-h-screen relative">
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
                  : usingClimatology
                    ? `${totalDestinationCount} destinations ranked by 3-year historical wind`
                    : `${totalDestinationCount} destinations ranked by wind + value`}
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
                    <AirportAutocomplete
                      value={origin}
                      onChange={(iata) => setOrigin(iata)}
                      placeholder="City or airport"
                      className="bg-transparent w-full text-base font-bold text-on-surface placeholder:text-outline/60 outline-none mt-0.5"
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
              <span className="text-[10px] uppercase tracking-widest font-bold text-on-surface">
                Sort By
              </span>
              <div className="flex flex-wrap gap-2">
                {SORT_OPTIONS.map((opt) => (
                  <button
                    key={opt.value}
                    onClick={() => handleSortChange(opt.value)}
                    className={`px-4 py-2 rounded-lg text-[10px] font-bold tracking-widest uppercase transition-all flex items-center gap-1.5 border ${
                      sortMode === opt.value
                        ? "border-2 border-primary bg-primary/10 text-primary"
                        : "border-primary/40 bg-surface-container-highest/20 text-on-surface-variant hover:border-primary/60 hover:bg-primary/5"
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
                  {/* Dates — editable inline so users don't have to bounce
                      back to /. "Flex" clears both params and reverts to
                      flex mode (climatology-weighted ranking over 14 days). */}
                  <FilterGroup label="Trip dates">
                    <div className="flex flex-col gap-2 w-full">
                      <div className="grid grid-cols-2 gap-2">
                        <label className="flex flex-col gap-1">
                          <span className="text-[10px] uppercase font-bold text-on-surface-variant tracking-widest">
                            Depart
                          </span>
                          <input
                            type="date"
                            value={departStr}
                            onChange={(e) =>
                              pushParams((p) => {
                                const v = e.target.value;
                                if (v) p.set("depart", v);
                                else p.delete("depart");
                              })
                            }
                            className="bg-surface-container border border-outline-variant/40 rounded-md px-2 py-1.5 text-sm text-on-surface outline-none focus:border-primary"
                          />
                        </label>
                        <label className="flex flex-col gap-1">
                          <span className="text-[10px] uppercase font-bold text-on-surface-variant tracking-widest">
                            Return
                          </span>
                          <input
                            type="date"
                            value={returnStr}
                            min={departStr || undefined}
                            onChange={(e) =>
                              pushParams((p) => {
                                const v = e.target.value;
                                if (v) p.set("return", v);
                                else p.delete("return");
                              })
                            }
                            className="bg-surface-container border border-outline-variant/40 rounded-md px-2 py-1.5 text-sm text-on-surface outline-none focus:border-primary"
                          />
                        </label>
                      </div>
                      {(departStr || returnStr) && (
                        <button
                          type="button"
                          onClick={() =>
                            pushParams((p) => {
                              p.delete("depart");
                              p.delete("return");
                              p.delete("date_mode");
                            })
                          }
                          className="self-start text-[11px] font-bold uppercase tracking-wider text-on-surface-variant hover:text-primary transition-colors"
                        >
                          Clear dates (use flex)
                        </button>
                      )}
                    </div>
                  </FilterGroup>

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

                  <div className="flex items-center justify-between gap-3 border-t border-outline-variant/30 pt-3 mt-1">
                    {/* Refresh — full page reload so wind + flight caches
                        get re-queried from scratch. Cheap UX, expensive in
                        API calls — fine for manual user action, not for
                        background polling. */}
                    <button
                      type="button"
                      onClick={() => window.location.reload()}
                      className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-primary hover:text-tertiary transition-colors"
                      title="Re-fetch wind and flight prices"
                    >
                      <span className="material-symbols-outlined text-[16px]">refresh</span>
                      Refresh
                    </button>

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
                        className="text-[11px] font-bold uppercase tracking-wider text-on-surface-variant hover:text-primary transition-colors"
                      >
                        Clear all
                      </button>
                    )}
                  </div>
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

        {/* Quiver nudge — contextual on /deals, kite mode only, hidden if
            user has any kite gear or has dismissed. See kite-size-nudge.tsx. */}
        <KiteSizeNudge />

        {/* Results — single column at every breakpoint. Two columns on
            wide screens forced the eye to ping-pong; one column reads
            top-to-bottom and gives each card more visual weight. */}
        <div className="px-6 md:px-12 max-w-6xl mx-auto w-full">
          <div className="grid grid-cols-1 gap-4">
            {loading
              ? Array.from({ length: 6 }).map((_, i) => (
                  <SkeletonCard key={i} />
                ))
              : sortedDestinations.slice(0, visibleCount).map((ranked, i) => {
                  // Read injected price by representativeAirport (destination's
                  // commercial hub) so the cached fetch from the batch above
                  // resolves to the same key the card asks for.
                  const k = origin
                    ? routeKey({
                        origin,
                        destination: representativeAirport(ranked.destination),
                        depart: effectiveDepart,
                      })
                    : null;
                  const injected = k && liftedPrices.has(k)
                    ? liftedPrices.get(k) ?? null
                    : undefined;
                  return (
                    <DestinationCard
                      key={ranked.destination.id}
                      ranked={ranked}
                      tripDays={tripDays}
                      rank={i + 1}
                      sortMode={sortMode}
                      origin={origin}
                      depart={effectiveDepart}
                      returnDate={effectiveReturn}
                      maxPriceUsd={maxPriceUsd}
                      injectedPrice={injected}
                      inBatch={!!origin}
                      ridePctOverride={ridePctOf(ranked.best)}
                    />
                  );
                })}
          </div>

          {/* Show Load more as long as there are MORE filtered spots than the
              user has visible — even if the current pool (capped at
              PREFETCH_LIMIT) has fewer destinations than that. Clicking past
              the pool ceiling grows poolSize via visibleCount, which pulls
              in additional spots → new destinations after clustering. */}
          {(filteredSpots.length > visibleCount || sortedDestinations.length > visibleCount) && (
            <div className="flex flex-col items-center gap-2 mt-8">
              <button
                onClick={() => setVisibleCount((n) => n + PAGINATION_STRIDE)}
                className="px-8 py-3 rounded-xl bg-primary/10 border-2 border-primary text-primary font-bold text-[11px] tracking-widest uppercase hover:bg-primary/20 transition-colors flex items-center gap-2"
              >
                <span className="material-symbols-outlined text-base">expand_more</span>
                Load more
              </button>
              <span className="text-[10px] uppercase tracking-widest text-outline">
                {visibleCount} of {Math.max(sortedDestinations.length, filteredSpots.length)} spots
              </span>
            </div>
          )}

          {/* Beyond-horizon empty state — only fires when climatology has no
              data either (spots without meanWindKtsByMonth, e.g. recent
              Notion additions that haven't been climatology-enriched). The
              banner above the list handles the normal beyond-horizon case. */}
          {!loading && forecastUnavailable && beyondHorizonInfo.beyond && !usingClimatology && (
            <div className="text-center py-20 max-w-xl mx-auto">
              <span className="material-symbols-outlined text-5xl text-primary mb-4 block">
                event_busy
              </span>
              <p className="text-on-surface text-lg mb-2 font-bold">
                Your dates are {beyondHorizonInfo.daysOut} days out — past our live forecast window.
              </p>
              <p className="text-sm text-on-surface-variant mb-4">
                We also don&apos;t have enough historical wind data for the spots that match your filters.
                Try a wider destination, or pick dates within{" "}
                {beyondHorizonInfo.horizonEnd.toLocaleDateString(undefined, {
                  month: "short",
                  day: "numeric",
                })}
                .
              </p>
              <button
                type="button"
                onClick={() => {
                  const today = new Date();
                  today.setHours(0, 0, 0, 0);
                  const start = new Date(today);
                  start.setDate(start.getDate() + 3);
                  const end = new Date(start);
                  end.setDate(end.getDate() + 7);
                  const iso = (d: Date) => d.toISOString().slice(0, 10);
                  pushParams((p) => {
                    p.set("depart", iso(start));
                    p.set("return", iso(end));
                    p.set("date_mode", "fixed");
                  });
                }}
                className="inline-flex items-center gap-2 px-6 py-3 rounded-xl bg-primary text-on-primary font-bold text-xs uppercase tracking-widest hover:opacity-90 transition-opacity"
              >
                <span className="material-symbols-outlined text-base">date_range</span>
                Show next 7 days instead
              </button>
            </div>
          )}

          {!loading && forecastUnavailable && !beyondHorizonInfo.beyond && (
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

          {!loading && !forecastUnavailable && activeSpots.length === 0 && (
            <div className="text-center py-20">
              <span className="material-symbols-outlined text-5xl text-outline mb-4 block">
                cloud_off
              </span>
              <p className="text-on-surface-variant text-lg">
                No wind data available for these dates.
              </p>
            </div>
          )}

          {!loading && activeSpots.length > 0 && sortedDestinations.length === 0 && (
            <div className="text-center py-20">
              <span className="material-symbols-outlined text-5xl text-outline mb-4 block">
                filter_alt_off
              </span>
              <p className="text-on-surface-variant text-lg mb-2">
                No destinations match your {activeFilterCount} active{" "}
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
