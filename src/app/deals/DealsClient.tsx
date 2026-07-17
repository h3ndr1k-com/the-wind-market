"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams, useRouter } from "next/navigation";
import { KiteSpot, RankedSpot, WaterCondition, SkillLevel, HourlyWind, Region } from "@/types";
import {
  rankSpotsForWindow,
  rankSpotsByClimatology,
  scoreWind,
  calculateWindDealScore,
  kiteableHoursPct,
  findSpotsBestMonths,
  enumerateMonthOptionsForSpot,
  flexCandidateWindows,
  windScoreForWindow,
  isPlausibleKiteableHours,
  MIN_CLIMATOLOGY_HOURS_PER_DAY,
  DISTANCE_DECAY_KM,
  type SpotBestMonth,
} from "@/lib/scoring";
import { getOriginRef, originRefFromCoords } from "@/lib/origin-coords";
import { regionForCountry } from "@/lib/regions";
import { useSportMode } from "@/components/providers/sport-mode-provider";
import { useWindData, useWindDataPrefetch } from "@/hooks/useWindData";
import { useGeolocation } from "@/hooks/useGeolocation";
import { useOriginAirport } from "@/hooks/useOriginAirport";
import { useCurrency } from "@/hooks/useCurrency";
import { useFlightPricesBatch, routeKey, type PriceRoute } from "@/hooks/useFlightPricesBatch";
import { compareDealMetrics } from "@/lib/deal-sort";
import { passesFlightResultFilters } from "@/lib/flight-result-filter";
import {
  COLD_PRICE_WAVE,
  COLD_WAVE_COOLDOWN_MS,
  coldPriceLimit,
  shouldAdvanceColdWave,
  advanceColdCursor,
} from "@/lib/cold-pricing";
import { DateOptimizer } from "@/components/deals/date-optimizer";
import { TopNav } from "@/components/layout/top-nav";
import { Footer } from "@/components/layout/footer";
import { DestinationCard } from "@/components/destinations/destination-card";
import {
  aggregateSpotsByDestination,
  representativeAirport,
} from "@/lib/destinations";
import { CITY_AIRPORTS } from "@/lib/city-airports";
import { monthAbbrevToIdx, findNearestAirport, haversineDistance, ymdLocal } from "@/lib/utils";
import { AirportAutocomplete } from "@/components/ui/airport-autocomplete";
import { AdBannerStrip } from "@/components/ui/ad-banner";
import { activeBanner } from "@/lib/ads-config";
import { ProgressBar } from "@/components/ui/progress-bar";
import { useMinDuration } from "@/hooks/useMinDuration";
import { KiteSizeNudge } from "@/components/deals/kite-size-nudge";
import { useProfile } from "@/hooks/useProfile";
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
  { value: "windValue", label: "Best Value", icon: "trending_up" },
  { value: "windOnly",  label: "Most Wind",            icon: "air" },
  // URL value stays bestPrice for existing bookmarks, but the behavior and
  // visible label are now literal: current round-trip fare, low to high.
  { value: "bestPrice", label: "Lowest Fare",           icon: "local_offer" },
];

// Two-tier wind fetching:
//  - Tier 1 (visible): live wind for the spots currently rendered (visibleCount)
//  - Tier 2 (prefetch): background-fetched wind for the next climatology-ranked
//    spots up to WIND_POOL_LIMIT, so sort modes (Wind Only / Wind Value) can
//    surface a hidden champion before the user clicks Load more.
// WIND_POOL_LIMIT is the wind-forecast pool ceiling. Open-Meteo is free +
// cached, so we fetch live wind for a WIDER set than we paginate/price — this
// is what lets genuinely-windy spots that sit past the climatology top-12 (e.g.
// nearby Caribbean trade-wind spots from YUL) surface into the top page. It is
// DECOUPLED from the PAID Duffel price fan-out (still capped via BATCH_FLOOR):
// the history that drove the old shared limit 150 → 50 → 12 was Duffel cost +
// INP, not wind, so widening the wind-only pool doesn't reintroduce it.
const WIND_POOL_LIMIT = 30;
// 10-then-Load More: the reveal gate below holds the loader until EVERY
// visible card's price has settled, so a 10-card first page never renders
// half-spinning. Load More pages in the next 10 and only fetches prices for
// that batch — see the lazy-price wiring around visibleCount below.
const PAGINATION_STRIDE = 10;
// Default-view wind-quality floor: destinations whose displayed riding-time %
// is below this are pushed past the first page so the default top-10 is always
// genuinely windy (a cheap, mediocre-wind spot can't ride a high wind-per-dollar
// score into the top slots). They stay reachable via "Load more". Bypassed when
// the user sets an explicit min-wind / min-ride filter.
const DEALS_DEFAULT_WIND_FLOOR_PCT = 60;
// Hard visibility floor for the wind-led discovery views: a spot whose kiteable
// % is below this is not a "best wind for your money" result and is dropped from
// the list entirely (not just demoted) — an 18–27% spot padding the page was the
// top complaint. Kept below DEALS_DEFAULT_WIND_FLOOR_PCT so the 40–60% band still
// shows, just after the strong spots. Bypassed when the user sets their own bar.
const DEALS_MIN_VISIBLE_WIND_PCT = 40;
// Pool selection floor: spots below these thresholds are guaranteed off-season
// for the trip month — not worth a live-forecast fetch. Replaces the old
// slot-cap that left global-discovery spots (Cancun, Tarifa, Brazil, Cape
// Verde) out of the pool from origins like Montreal in May.
// MIN_CLIMATOLOGY_HOURS: primary — 5-yr Open-Meteo kiteable-hours data.
//   2 h/day = the kite minimum at this scale; should become per-sport in v2.0.
// MIN_CLIMATOLOGY_KTS: fallback for the ~44 spots not yet enriched from the
//   5-yr scrape (still carry only the legacy meanWindKtsByMonth value).
// Shared with the home climatology explorer via scoring.ts so the two can't
// drift — a country shown in the explorer for a month always clears this gate.
const MIN_CLIMATOLOGY_HOURS = MIN_CLIMATOLOGY_HOURS_PER_DAY;  // hours/day
const MIN_CLIMATOLOGY_KTS = 15;   // kts (legacy fallback)

export function DealsClient(props: DealsClientProps) {
  return (
    <PriceRegistryProvider>
      <DealsClientInner {...props} />
    </PriceRegistryProvider>
  );
}

// Same 9-region list as search-window.tsx's header destination picker —
// duplicated (not imported) because that file also defines it locally;
// keep both in sync with the Region union in src/types/index.ts.
const REGIONS: Region[] = [
  "North America",
  "Caribbean",
  "Central America",
  "South America",
  "Europe",
  "Africa",
  "Middle East",
  "Asia",
  "Oceania",
];

// Comfortable (not just flyable) minimum wind per kite size.
// Used to personalise rideableThreshold when the user has saved gear.
// Values are the lower bound of the sweet spot — not the absolute
// threshold where the kite barely gets airborne.
const KITE_MIN_WIND_KTS: Record<string, number> = {
  "5m": 28, "6m": 26, "7m": 24, "8m": 22, "9m": 20,
  "10m": 18, "11m": 16, "12m": 15, "13m": 14, "14m": 13,
  "15m": 12, "16m": 11, "17m": 10, "18m": 9,
};

function DealsClientInner({ spots }: DealsClientProps) {
  const searchParams = useSearchParams();
  const router = useRouter();
  const { location, requestLocation } = useGeolocation();
  const { sportMode } = useSportMode();
  const { origin: profileOrigin, setOrigin, clearOrigin } = useOriginAirport();
  const { currency } = useCurrency();
  const { profile } = useProfile();

  // Origin fallback: explicit profile/typed airport wins; otherwise derive the
  // nearest airport from browser geolocation so first-time visitors still get
  // flight prices (and the leaderboard ranks by ROI, not wind-only). Mirrors
  // HomeClient/TrendingSpots. Empty string = no origin known anywhere.
  useEffect(() => {
    if (!profileOrigin && !location) requestLocation();
  }, [profileOrigin, location, requestLocation]);
  const geoOrigin = useMemo(
    () => (location ? findNearestAirport(location.lat, location.lon).code : null),
    [location],
  );
  // ?from=DUB in a shared /deals link must also price flights for a visitor
  // with no stored origin and no geolocation — without this the page shows
  // "Deals for DUB" (display uses the same param) but never fetches a single
  // price. Only trusted when it resolves against the curated airport table.
  const paramOrigin = useMemo(() => {
    const raw = (searchParams.get("from") || "").trim().toUpperCase();
    if (!/^[A-Z]{3}$/.test(raw)) return null;
    return CITY_AIRPORTS.some((a) => a.iata.toUpperCase() === raw) ? raw : null;
  }, [searchParams]);
  const origin = profileOrigin || paramOrigin || geoOrigin || "";
  // Resolve the DEPARTURE AIRPORT to coordinates so every distance signal
  // (pool bias, trip-score decay, the nearest-first value sort) is anchored on
  // where the user actually flies FROM — not their browser location. Prefer the
  // curated origin table; fall back to nearest-hub from geolocation; null when
  // neither is known (distance then disabled → graceful wind-only ranking).
  const originRef = useMemo(
    () =>
      getOriginRef(origin) ??
      (location ? originRefFromCoords(location.lat, location.lon) : null),
    [origin, location],
  );
  const [sortMode, setSortMode] = useState<SortMode>("windValue");
  // Paginate results: start at PAGINATION_STRIDE, "Load more" reveals the
  // next stride. Wind data for the visible set is fetched eagerly; wind for
  // climatology-ranked spots up to WIND_POOL_LIMIT is fetched in the
  // background so sort modes can surface hidden champions.
  const [visibleCount, setVisibleCount] = useState<number>(PAGINATION_STRIDE);
  // Cold-window pricing cursor: how many of the visible destinations we've
  // released to the live Duffel fan-out so far. Grows a wave at a time as each
  // wave settles (see the auto-advance effect) so bursts stay inside Duffel's
  // ~10-15/min budget. Flex is paced too because a cold origin can miss L2.
  const [coldPricedCount, setColdPricedCount] = useState<number>(COLD_PRICE_WAVE);

  const cityParam = searchParams.get("city") || searchParams.get("from") || "";
  const departStr = searchParams.get("depart") || "";
  const returnStr = searchParams.get("return") || "";
  const tripLenParam = searchParams.get("trip_len") || "";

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
  // Max Stops preference: 0=nonstop, 1, 2, or null=any. Set in the home search
  // Options and the FILTERS popover here. null when absent/blank.
  const maxStops = searchParams.get("max_stops")
    ? Number(searchParams.get("max_stops"))
    : null;
  // Max flight duration (hours), one-way. Set in the same Options popover
  // (search-window.tsx). null=no cap — filtered per-card in destination-card.tsx
  // against the real outboundDurationMin/returnDurationMin once priced.
  const maxDurationHrs = searchParams.get("max_dur")
    ? Number(searchParams.get("max_dur"))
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

  // Flex-mode month chip filter from the home-page search window. Empty/absent =
  // "Any" (full FLEX_HORIZON_MONTHS window). Set form lets the scoring helpers
  // skip disallowed months in their inner loop — preserves the "best month
  // AMONG allowed set" semantic instead of "best month overall, then dropped".
  const allowedMonthIdxs = useMemo(() => {
    const raw = searchParams.get("months") || "";
    if (!raw) return undefined;
    const idxs = raw
      .split(",")
      .map((s) => monthAbbrevToIdx(s.trim()))
      .filter((i) => i >= 0);
    return idxs.length > 0 ? new Set(idxs) : undefined;
  }, [searchParams]);

  // Rideable threshold = the "what wind can I actually kite in?" floor used
  // by the kiteable-hours % math. Derived from the user's quiver (lowest-wind
  // kite they own) with a 15-kt fallback.
  //
  // NOTE: this used to also fall back through `minWind` (the URL param from
  // the "Min Wind Speed" search filter), but that silently coupled two UI
  // controls that look independent: Min Wind 20 + Min Riding 60% then meant
  // "60% of hours at ≥20 kts" instead of "60% at typical rideable wind",
  // making the combined filter unintentionally strict (Caribbean spots in
  // June failed even though they're clearly kiteable). minWind is now used
  // ONLY as a hard peak-wind floor in matchesFilters — kept separate from
  // the riding-time threshold so each filter does exactly what its label says.
  const quiverMinWind = useMemo(() => {
    const kites = profile.gear.filter((g) => g.type === "kite");
    if (kites.length === 0) return null;
    const mins = kites.map((g) => KITE_MIN_WIND_KTS[g.size] ?? 15);
    return Math.min(...mins);
  }, [profile.gear]);
  const rideableThreshold = quiverMinWind ?? 15;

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
    (maxStops != null ? 1 : 0) +
    (maxDurationHrs != null ? 1 : 0) +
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

  function setMinRide(value: number | null) {
    pushParams((p) => {
      if (value == null) p.delete("min_ride");
      else p.set("min_ride", String(value));
    });
  }

  function setMaxStops(value: number | null) {
    pushParams((p) => {
      if (value == null) p.delete("max_stops");
      else p.set("max_stops", String(value));
    });
  }

  // Destination scope — mirrors the search-window picker (type + value pair)
  // so the same URL params (dest_type/dest) work whichever control set them.
  function setDestination(type: string, value: string) {
    pushParams((p) => {
      if (type === "world") {
        p.delete("dest_type");
        p.delete("dest");
        return;
      }
      p.set("dest_type", type);
      if (value) p.set("dest", value);
      else p.delete("dest");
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
  // "T00:00:00" pins the parse to LOCAL midnight — bare "YYYY-MM-DD" parses
  // as UTC midnight, which is the previous local day in UTC- timezones, so
  // month/day reads off these Dates drifted a day for e.g. Montreal users.
  const departDate = useMemo(
    () => (departStr ? new Date(departStr + "T00:00:00") : null),
    [departStr]
  );
  const returnDate = useMemo(
    () => (returnStr ? new Date(returnStr + "T00:00:00") : null),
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
  const effectiveDepart = departStr || ymdLocal(tripWindow.start);
  const effectiveReturn = returnStr || ymdLocal(tripWindow.end);

  // Options for the destination filter's Country/Spot selects. Same
  // derivation as search-window.tsx's header picker so both controls list
  // identical values.
  const countries = useMemo(
    () => [...new Set(spots.map((s) => s.country))].sort(),
    [spots],
  );
  const spotNames = useMemo(
    () =>
      spots
        .map((s) => ({ id: s.id, name: s.name, country: s.country }))
        .sort((a, b) => a.name.localeCompare(b.name)),
    [spots],
  );

  // Pre-selection: apply hard filters (destination + water + skill) to the
  // full spot list BEFORE picking candidates, climatology-rank what's left,
  // and only fetch live forecasts for the top N. Soft filters (min_ride %)
  // still run after the live forecasts arrive.
  // Full filter set — total spots matching the user's hard filters. Distinct
  // from the (size-capped) liveCandidates pool that actually gets clustered
  // and forecast-fetched. We compare visibleCount against this so the Load
  // more button stays clickable through every spot in the filter set, not
  // just the first WIND_POOL_LIMIT-worth.
  const filteredSpots = useMemo(() => {
    return spots.filter((spot) => {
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

  // Flex mode = no fixed dates in URL. In flex mode we replace the
  // "one trip window applied to every spot" model with per-spot peak
  // months: each spot is ranked by its own best month in the next
  // FLEX_HORIZON_MONTHS, and its flight price is queried for THAT month.
  // This is the change that lets top-10 results span different months
  // (Bonaire-Jul, Tarifa-Aug, Cape Town-Nov) instead of always showing
  // the same locked week.
  //
  // Horizon is conditional: when the user explicitly picks months (the
  // popover now offers all 12), honor selections up to a full year out so a
  // far month like next March isn't silently dropped — its flights show as
  // estimates / Skyscanner deep-links past the ~6-month pricing horizon. With
  // no months picked (default "any"), keep 6 months so the default leaderboard
  // favors near-term, actually-priceable seasons.
  const FLEX_HORIZON_MONTHS = allowedMonthIdxs ? 12 : 6;
  const isFlexMode = !departStr && !returnStr;
  // Single-spot flex: when the user picks ONE spot AND flex dates, we
  // flip the result list semantics. Instead of "best spots, each at
  // their own best month" the page becomes "best date options for THIS
  // spot, ranked by ROI". Required by partner review: "Flex dates + one
  // spot didn't work — should be top 10 cheapest dates + best wind for
  // SAME spot."
  const isSingleSpotFlex = isFlexMode && destType === "spot" && !!destValue;
  const singleSpotForFlex = useMemo(() => {
    if (!isSingleSpotFlex) return null;
    return spots.find((s) => s.id === destValue) ?? null;
  }, [isSingleSpotFlex, spots, destValue]);
  const flexTripLen = useMemo(() => {
    const p = searchParams.get("trip_len");
    return p ? Math.max(1, Number(p)) : FLEX_DEFAULT_TRIP_LEN;
  }, [searchParams]);

  // Month-flex: the user picked a SPECIFIC month (e.g. "August, 7 days").
  // The Saturday-anchored candidate machinery below was built for the default
  // "any month" flex view whose warm cron pre-prices each destination's own
  // peak month — a user-forced month is a warm-cache miss by construction, so
  // this mode prices through the Travelpayouts month sweep instead (real
  // cheapest dates per destination, no Duffel). See tpMonthWindows below.
  const isMonthFlex = isFlexMode && allowedMonthIdxs != null && !isSingleSpotFlex;

  // Enumerate every qualifying month-window for the single chosen spot.
  // Threshold drops to 1 h/day (vs MIN_CLIMATOLOGY_HOURS=2 for multi-spot
  // flex) — when the user has already committed to one spot, they're
  // saying "tell me when this spot works, even marginally" rather than
  // "show me only its in-season months". Empty when not in single-spot flex.
  const singleSpotFlexOptions = useMemo<SpotBestMonth[]>(() => {
    if (!singleSpotForFlex) return [];
    return enumerateMonthOptionsForSpot(
      singleSpotForFlex,
      FLEX_HORIZON_MONTHS,
      flexTripLen,
      1,
      allowedMonthIdxs,
    );
  }, [singleSpotForFlex, flexTripLen, allowedMonthIdxs, FLEX_HORIZON_MONTHS]);

  // Per-spot best-month entries (sorted by peak hours/day, ties to closer
  // month). Empty in fixed mode — the rest of the file short-circuits on
  // `isFlexMode` so no flex compute happens when the user picked dates.
  const flexSpotMonths = useMemo<SpotBestMonth[] | null>(() => {
    if (!isFlexMode) return null;
    return findSpotsBestMonths(
      filteredSpots,
      FLEX_HORIZON_MONTHS,
      flexTripLen,
      MIN_CLIMATOLOGY_HOURS,
      allowedMonthIdxs,
    );
  }, [isFlexMode, filteredSpots, flexTripLen, allowedMonthIdxs, FLEX_HORIZON_MONTHS]);

  // Per-destination CANDIDATE trip windows for the cluster's top spot: ≤3
  // weekly (Saturday) windows spread across the destination's peak month, via
  // the shared flexCandidateWindows helper. SAME helper the warm-prices cron
  // uses (see warm-windows.ts) so priced-set === warm-set → every card is a
  // warm-cache hit on load, not a live Duffel fan-out. Weekly step gives real
  // price spread (3 consecutive days barely differ) and aligns with the cron's
  // Saturday anchor. No global month filter ("any") → this destination's
  // recommended peak month only.
  const saturdayWindowsByDestination = useMemo(() => {
    const m = new Map<
      string,
      Array<{ depart: string; returnDate: string; hoursPerDay: number }>
    >();
    if (!flexSpotMonths) return m;
    for (const entry of flexSpotMonths) {
      const destId = entry.spot.destinationId ?? entry.spot.id;
      if (m.has(destId)) continue;
      const monthFilter = allowedMonthIdxs ?? new Set([entry.monthIdx]);
      const days = flexCandidateWindows(entry.spot, monthFilter, flexTripLen);
      const windows = days.map((w) => ({
        depart: w.departISO,
        returnDate: w.returnISO,
        hoursPerDay: w.hoursPerDay,
      }));
      // Last-ditch: spot yielded no bookable in-season day (missing
      // climatology). Keep it on its peak-month entry so the card still
      // renders a date rather than vanishing.
      m.set(
        destId,
        windows.length > 0
          ? windows
          : [
              {
                depart: entry.departISO,
                returnDate: entry.returnISO,
                hoursPerDay: entry.hoursPerDay,
              },
            ],
      );
    }
    return m;
  }, [flexSpotMonths, flexTripLen, allowedMonthIdxs]);

  // Month-flex TP windows: destinationId → the ≤3 cheapest REAL trip dates in
  // the chosen month (from /api/flights/month-windows). State is declared here
  // so the merged candidate map below can consume it; the fetch effect lives
  // further down (it needs airportByDestination). tpMonthReady gates the
  // priceRoutes fan-out so we never price the placeholder Saturdays first and
  // the TP dates second (a full duplicate fetch cycle).
  const [tpMonthWindows, setTpMonthWindows] = useState<
    Map<string, Array<{ depart: string; returnDate: string }>>
  >(new Map());
  const [tpMonthReady, setTpMonthReady] = useState(false);

  // Canonical per-destination candidate windows. Default flex keeps the
  // Saturday anchors (they match the warm cron's keys). Month-flex swaps in
  // the TP month-sweep dates per destination once fetched — this is what makes
  // dates VARY per destination instead of everyone anchoring to the first
  // Saturday of the month. Destinations TP has never seen keep their Saturday
  // fallback (card degrades to a Skyscanner link).
  const candidateWindowsByDestination = useMemo(() => {
    if (!isMonthFlex || tpMonthWindows.size === 0) return saturdayWindowsByDestination;
    const merged = new Map(saturdayWindowsByDestination);
    for (const [destId, wins] of tpMonthWindows) {
      if (wins.length === 0) continue;
      // hoursPerDay is a per-month climatology constant — identical across
      // any dates inside the month, so inherit it from the Saturday entry.
      const hoursPerDay = saturdayWindowsByDestination.get(destId)?.[0]?.hoursPerDay ?? 0;
      merged.set(
        destId,
        wins.map((w) => ({ depart: w.depart, returnDate: w.returnDate, hoursPerDay })),
      );
    }
    return merged;
  }, [isMonthFlex, tpMonthWindows, saturdayWindowsByDestination]);

  // destinationId → top spot (by climatology wind), for feeding the live
  // forecast into the cheapest-day pick. Price-independent so it stays stable.
  const spotByDestination = useMemo(() => {
    const m = new Map<string, KiteSpot>();
    if (!flexSpotMonths) return m;
    for (const e of flexSpotMonths) {
      const id = e.spot.destinationId ?? e.spot.id;
      if (!m.has(id)) m.set(id, e.spot);
    }
    return m;
  }, [flexSpotMonths]);

  const liveCandidates = useMemo(() => {
    const filtered = filteredSpots;
    const poolSize = Math.max(visibleCount, WIND_POOL_LIMIT);

    // Flex branch: spots are already ranked by their own peak month over
    // FLEX_HORIZON_MONTHS (and gated against each spot's bestMonths in
    // scoring.ts, so only true peak-season picks make it through). The
    // off-season tail that used to be appended here was dropped because
    // (a) tail spots had no per-spot window → fell back to the global
    // today+30 default, making every off-season card show the same date
    // (the "all June 14–21" cluster); and (b) it surfaced winter-peak
    // spots in summer searches (Lognitri in May), polluting the result
    // list with picks that wouldn't actually be good trips.
    if (flexSpotMonths) {
      return flexSpotMonths.map((e) => e.spot).slice(0, poolSize);
    }

    const month = tripWindow.start.getMonth() + 1;
    const monthIdx = month - 1;
    // Pool selection: climatology floor (quality gate) first, so the pool
    // expresses "spots that could plausibly be windy this month" instead of
    // "top N by historical wind". Then sort by climatology so the strongest
    // historical candidates fetch first into Tier 1 / Tier 2. Then cap at
    // WIND_POOL_LIMIT to bound parallel fetches.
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
    // Distance-bias the windy pool toward the DEPARTURE AIRPORT so the live-
    // forecast budget (WIND_POOL_LIMIT) goes to spots that are windy AND near,
    // not only the globally-windiest far ones. windWeight comes from the
    // climatology RANK POSITION (unit-free, 1→0) so the ~44 kts-fallback spots
    // can't outrank hours-enriched spots via unit drift; distance decay reuses
    // the shared DISTANCE_DECAY_KM. Pure wind order kept when origin is unknown.
    const N = climatologyRanked.length;
    const windyNear = originRef
      ? climatologyRanked
          .map((s, i) => {
            const dm = Math.exp(
              -haversineDistance(originRef.lat, originRef.lon, s.lat, s.lon) /
                DISTANCE_DECAY_KM,
            );
            return { s, key: ((N - i) / N) * dm };
          })
          .sort((a, b) => b.key - a.key)
          .map((x) => x.s)
      : climatologyRanked;
    // Off-season / data-missing spots: append after the climatology cluster
    // so a kiter who keeps clicking Load more can paginate through every
    // spot in their filter set — not just the in-season ones. The eligible
    // cluster still surfaces first (best wind for the month), so this is
    // additive: it only affects ranks past the in-season tail.
    const eligibleIds = new Set(climatologyEligible.map((s) => s.id));
    const offSeason = filtered.filter((s) => !eligibleIds.has(s.id));
    const allRanked = [...windyNear, ...offSeason];
    return allRanked.slice(0, poolSize);
  }, [filteredSpots, flexSpotMonths, tripWindow, sportMode, visibleCount, originRef]);

  const candidateIds = useMemo(
    () => liveCandidates.map((s) => s.id),
    [liveCandidates],
  );

  // Flex spots whose recommended trip falls INSIDE the 14-day live horizon.
  // These are the only flex spots that need a live fetch — for them the
  // forecast IS the trip, so we rank on real wind (not climatology) and a
  // dead-calm near-term spot can't ride its historical average to the top.
  // Far-month spots stay climatology-only (no fetch), keeping Open-Meteo light.
  const inHorizonSpotIds = useMemo(() => {
    const s = new Set<string>();
    if (!flexSpotMonths) return s;
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    for (const e of flexSpotMonths) {
      const destId = e.spot.destinationId ?? e.spot.id;
      // Earliest candidate departure for this destination (the cheapest-day
      // scan can pick any of these), falling back to the recommended window.
      let minDaysAhead = e.daysAhead;
      const cands = candidateWindowsByDestination.get(destId);
      if (cands) {
        for (const c of cands) {
          const da = Math.round(
            (new Date(c.depart + "T00:00:00").getTime() - today.getTime()) / 86400000,
          );
          if (da < minDaysAhead) minDaysAhead = da;
        }
      }
      // The FULL trip (depart + length) must fit inside the live-forecast
      // horizon to rank on / pick by live wind; otherwise it runs past the
      // forecast and we use history. Keeps fetch, ranking, and date-pick
      // consistent on one horizon test.
      if (minDaysAhead + flexTripLen <= FORECAST_HORIZON_DAYS) s.add(e.spot.id);
    }
    return s;
  }, [flexSpotMonths, candidateWindowsByDestination, flexTripLen, FORECAST_HORIZON_DAYS]);

  // Tier 1 (visible): eager fetch for the spots actually being rendered. In
  // flex mode we fetch ONLY the in-horizon spots (above) — most flex peaks sit
  // months out and would just burn Open-Meteo quota for data we'd ignore.
  const visibleIds = useMemo(
    () =>
      isFlexMode
        ? candidateIds.filter((id) => inHorizonSpotIds.has(id))
        : candidateIds.slice(0, visibleCount),
    [isFlexMode, candidateIds, visibleCount, inHorizonSpotIds],
  );
  // Tier 2 (prefetch): idle-priority fetch for climatology-ranked spots
  // beyond what's visible, up to WIND_POOL_LIMIT. Empty once the user has
  // paginated past the prefetch ceiling. Also skipped in flex mode.
  const prefetchIds = useMemo(
    () =>
      isFlexMode || visibleCount >= WIND_POOL_LIMIT
        ? []
        : candidateIds.slice(visibleCount, WIND_POOL_LIMIT),
    [isFlexMode, candidateIds, visibleCount],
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
      originRef ?? location,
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
  }, [liveCandidates, forecasts, windWindow, originRef, location, rideableThreshold]);

  // Live ranked spots keyed by spot id. Lets the flex climatology branch swap
  // in the REAL forecast for spots whose trip falls inside the 14-day horizon,
  // instead of ranking them on historical averages. Empty until forecasts load.
  const liveById = useMemo(() => {
    const m = new Map<string, RankedSpot>();
    for (const r of rankedSpots) m.set(r.spot.id, r);
    return m;
  }, [rankedSpots]);

  // destinationId → the ONE candidate window the destination is scored on:
  // best wind signal across its own candidate windows (live windScoreForWindow
  // where the window sits inside the forecast horizon, climatology hours/day
  // scaled to 0-100 otherwise — same blend bestWindowByDestination uses).
  // Price- and origin-independent. Stars, the 40% floor, the advertised
  // month badge, and the pre-price date lookup must all read THIS window;
  // scoring the earliest window while advertising the windiest let a card
  // say "TYPICAL SEP · EPIC" yet carry (and be floored on) an 8% July live
  // score — the Jobos-tops-DUB bug.
  const flexStarWindowByDest = useMemo(() => {
    const m = new Map<string, { depart: string; returnDate: string }>();
    if (!flexSpotMonths) return m;
    for (const e of flexSpotMonths) {
      const destId = e.spot.destinationId ?? e.spot.id;
      if (m.has(destId)) continue;
      const cands = candidateWindowsByDestination.get(destId);
      if (!cands || cands.length === 0) continue;
      const full = forecasts?.get(e.spot.id) ?? [];
      let best = cands[0];
      let bestSignal = -1;
      for (const c of cands) {
        const live = windScoreForWindow(
          full, c.depart, flexTripLen, e.spot.id, rideableThreshold, sportMode,
        );
        const signal = live != null ? live : Math.min(100, (c.hoursPerDay / 10) * 100);
        if (signal > bestSignal) {
          bestSignal = signal;
          best = c;
        }
      }
      m.set(destId, { depart: best.depart, returnDate: best.returnDate });
    }
    return m;
  }, [
    flexSpotMonths,
    candidateWindowsByDestination,
    forecasts,
    flexTripLen,
    rideableThreshold,
    sportMode,
  ]);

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
    const DAYLIGHT_KITE_HOURS = 10;

    // Flex branch: synthesize from each spot's OWN best month (already
    // pre-sorted in flexSpotMonths). windScore uses that month's hours/day
    // — not the trip-window month — so a spot peaking in Dec at 9h/day
    // outranks one peaking in Jul at 6h/day, regardless of "today's"
    // month. This is the per-spot heterogeneity the user is asking for.
    if (flexSpotMonths) {
      return flexSpotMonths
        // Drop spots whose chosen month is implausible at their latitude —
        // see isPlausibleKiteableHours for the two ceilings (astronomical
        // daylight + script's 10h kiting window). findSpotsBestMonths now
        // applies the same gate when picking the peak, so most bad spots
        // already fall back to a plausible month; this filter catches the
        // rare case where EVERY in-horizon month is corrupted.
        .filter((e) => isPlausibleKiteableHours(e.hoursPerDay, e.spot.lat, e.monthIdx))
        .map((e) => {
          // When the full trip fits inside the 14-day horizon (inHorizonSpotIds,
          // same gate used to fetch + to pick the date), the forecast IS the
          // trip — use it instead of climatology. A spot whose forecast is dead
          // calm (2 kt) must NOT ride its 63% historical average to the top (the
          // reported bug). Beyond the horizon, climatology is all we have.
          const live = liveById.get(e.spot.id);
          if (inHorizonSpotIds.has(e.spot.id) && live && (live.totalDays ?? 0) > 0) {
            // Rank on the destination's STARRED window (best candidate, price-
            // independent for stable sorting), NOT the generic today+3..+15
            // live window — otherwise windy days OUTSIDE the trip could rescue a
            // calm trip. Clip the forecast to the window and recompute ALL wind
            // fields from it, so the sort, ridePctOf (reads .forecast), filters,
            // and tiebreaks every use trip-window numbers, not the generic ones.
            const destId = e.spot.destinationId ?? e.spot.id;
            const depart = flexStarWindowByDest.get(destId)?.depart ?? e.departISO;
            const full = forecasts?.get(e.spot.id) ?? [];
            const endD = new Date(depart + "T00:00:00");
            endD.setDate(endD.getDate() + Math.max(0, flexTripLen - 1));
            const endStr = ymdLocal(endD);
            const clipped = full.filter((h) => {
              const d = h.time.split("T")[0];
              return d >= depart && d <= endStr;
            });
            const pct = windScoreForWindow(
              full, depart, flexTripLen, e.spot.id, rideableThreshold, sportMode,
            );
            // pct === null means the window isn't fully covered by live data —
            // do NOT fall back to the generic-window `live` object (that's the
            // bug); fall through to climatology (history) below instead.
            if (pct != null) {
              const w = scoreWind(clipped, sportMode);
              return {
                ...live,
                forecast: clipped,
                kiteableDaysPct: pct,
                kiteableDays: Math.round((pct / 100) * flexTripLen),
                totalDays: flexTripLen,
                windScore: w.score,
                avgWindSpeedKts: w.avgSpeedKts,
                peakWindSpeedKts: w.peakSpeedKts,
                dominantDirection: w.dominantDirection,
              };
            }
          }
          // Hard-cap at the script's actual window (9–18 = 10 hours/day max).
          // The UTC bug can produce values like 10.84 that pass the
          // astronomical filter yet exceed the theoretical 10-hour ceiling,
          // inflating windScore for tropical spots vs equally-windy peers.
          const cappedHours = Math.min(DAYLIGHT_KITE_HOURS, e.hoursPerDay);
          return {
            spot: e.spot,
            windScore: cappedHours,
            proximityScore: 0,
            compositeScore: cappedHours,
            avgWindSpeedKts: 0,
            peakWindSpeedKts: 0,
            dominantDirection: 0,
            forecast: [] as HourlyWind[],
            totalDays: 0,
            kiteableDays: 0,
            kiteableDaysPct: Math.min(100, (cappedHours / DAYLIGHT_KITE_HOURS) * 100),
          };
        });
    }

    if (!beyondHorizonInfo.beyond) return [];
    const idx = tripWindow.start.getMonth();
    return liveCandidates
      // Drop spots whose climatology cell for the trip month is implausible
      // at their latitude (corrupted upstream data). Same gate the flex
      // branch uses — see isPlausibleKiteableHours.
      .filter((spot) => {
        const raw = spot.kiteableHoursByMonth?.[idx] ?? 0;
        return isPlausibleKiteableHours(raw, spot.lat, idx);
      })
      .map((spot) => {
        const raw = spot.kiteableHoursByMonth?.[idx] ?? 0;
        const hoursPerDay = Math.min(DAYLIGHT_KITE_HOURS, raw);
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
  }, [
    flexSpotMonths,
    beyondHorizonInfo.beyond,
    liveCandidates,
    tripWindow,
    liveById,
    inHorizonSpotIds,
    forecasts,
    flexStarWindowByDest,
    flexTripLen,
    rideableThreshold,
    sportMode,
  ]);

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
  // when the trip is beyond the live horizon. Flex mode is always
  // climatology — each spot's peak month is the source of truth, and most
  // peaks sit outside the 14-day live-forecast horizon anyway.
  const usingClimatology =
    isFlexMode || (beyondHorizonInfo.beyond && climatologySpots.length > 0);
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
  const { prices: liftedPrices, loading: pricesLoading, settled: pricesSettled } = useFlightPricesBatch(priceRoutes, maxStops);

  // destinationId → representative (commercial-hub) IATA. Built once from the
  // pre-filter spot set so the routeKey lookups below resolve even before the
  // sort/filter pipeline runs.
  const airportByDestination = useMemo(() => {
    const m = new Map<string, string>();
    for (const c of aggregateSpotsByDestination(activeSpots)) {
      m.set(c.destination.id, representativeAirport(c.destination));
    }
    return m;
  }, [activeSpots]);

  // Month-flex TP window fetch (state declared next to the merged candidate
  // map above). One cheap request per candidate destination — TP serves
  // cached fares, so the whole sweep resolves in a couple of seconds with
  // zero Duffel involvement. Misses simply never enter tpMonthWindows.
  //
  // The request list is derived in a memo and the effect keys on its STRING
  // signature: the upstream maps (airportByDestination ← activeSpots) rebuild
  // identity every time live wind streams in, and keying the effect on the
  // objects made it abort/restart the sweep on every chunk — 200+ duplicate
  // fetches and a `ready` flag that never latched.
  const monthFlexRequests = useMemo(() => {
    if (!isMonthFlex || !origin) return [];
    const seen = new Set<string>();
    const requests: Array<{ destId: string; airport: string; month: string }> = [];
    for (const e of flexSpotMonths ?? []) {
      const destId = e.spot.destinationId ?? e.spot.id;
      if (seen.has(destId)) continue;
      seen.add(destId);
      const airport = airportByDestination.get(destId);
      const month = saturdayWindowsByDestination.get(destId)?.[0]?.depart.slice(0, 7);
      if (!airport || !month) continue;
      requests.push({ destId, airport, month });
      // flexSpotMonths is already ranked; two pages' worth covers everything
      // the user can reach before a Load More re-fires this effect's inputs.
      if (requests.length >= 24) break;
    }
    return requests;
  }, [isMonthFlex, origin, flexSpotMonths, airportByDestination, saturdayWindowsByDestination]);
  const monthFlexSig = useMemo(
    () =>
      [
        origin ?? "",
        flexTripLen,
        maxStops ?? "",
        monthFlexRequests.map((r) => `${r.destId}:${r.airport}:${r.month}`).join(","),
      ].join("|"),
    [origin, flexTripLen, maxStops, monthFlexRequests],
  );
  const monthFlexRequestsRef = useRef(monthFlexRequests);
  monthFlexRequestsRef.current = monthFlexRequests;

  useEffect(() => {
    if (!isMonthFlex || !origin) {
      setTpMonthWindows((prev) => (prev.size === 0 ? prev : new Map()));
      setTpMonthReady(false);
      return;
    }
    const controller = new AbortController();
    let cancelled = false;
    setTpMonthWindows((prev) => (prev.size === 0 ? prev : new Map()));
    setTpMonthReady(false);

    const requests = monthFlexRequestsRef.current;
    if (requests.length === 0) {
      setTpMonthReady(true);
      return;
    }

    (async () => {
      const results = new Map<string, Array<{ depart: string; returnDate: string }>>();
      const CHUNK = 6;
      for (let i = 0; i < requests.length && !cancelled; i += CHUNK) {
        await Promise.all(
          requests.slice(i, i + CHUNK).map(async (req) => {
            try {
              const p = new URLSearchParams({
                origin,
                dest: req.airport,
                month: req.month,
                tripLen: String(flexTripLen),
              });
              if (maxStops != null) p.set("maxStops", String(maxStops));
              const res = await fetch(`/api/flights/month-windows?${p.toString()}`, {
                signal: controller.signal,
              });
              if (!res.ok) return;
              const json = (await res.json()) as {
                windows?: Array<{ depart: string; returnDate: string }>;
              };
              if (json.windows && json.windows.length > 0) {
                results.set(
                  req.destId,
                  json.windows.map((w) => ({ depart: w.depart, returnDate: w.returnDate })),
                );
              }
            } catch {
              // Abort or network failure → destination keeps its Saturday
              // fallback window; the card degrades to a Skyscanner link.
            }
          }),
        );
        if (cancelled) return;
        setTpMonthWindows(new Map(results));
      }
      if (!cancelled) setTpMonthReady(true);
    })();

    return () => {
      cancelled = true;
      controller.abort();
    };
    // Keyed on the content signature (see comment above) — the request list
    // itself is read from the ref so identity churn can't restart the sweep.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isMonthFlex, origin, monthFlexSig]);

  // The cheapest-day pick: among a destination's candidate DAYS, choose the one
  // that maximizes wind-per-dollar = windPct ÷ flight price.
  //   - windPct comes from the LIVE forecast when the day is inside the 14-day
  //     horizon (windScoreForWindow), else from climatology (flat across a
  //     month). So a genuinely windy-and-cheap day wins; when wind is flat or
  //     dead-calm, the ROI tie falls to the CHEAPEST day — "best prices with the
  //     windiest days". Falls back to the earliest bookable day (element 0)
  //     until a destination has at least one priced candidate.
  const bestWindowByDestination = useMemo(() => {
    const m = new Map<string, { depart: string; returnDate: string }>();
    if (!origin) return m;
    const EPS = 1e-9;
    for (const [destId, candidates] of candidateWindowsByDestination) {
      const airport = airportByDestination.get(destId);
      if (!airport) continue;
      const spot = spotByDestination.get(destId);
      const forecast = (spot && forecasts?.get(spot.id)) || [];
      let bestRoi = -Infinity;
      let bestPrice = Infinity;
      let best: { depart: string; returnDate: string } | null = null;
      for (const c of candidates) {
        const fp = liftedPrices.get(
          routeKey({
            origin,
            destination: airport,
            depart: c.depart,
            returnDate: c.returnDate,
            maxStops,
          }),
        );
        const amount = fp ? parseFloat(fp.amount) : NaN;
        if (!Number.isFinite(amount) || amount <= 0) continue;
        // Live wind % for this exact window when inside the forecast horizon;
        // null → beyond horizon → use climatology hours (0–10) scaled to 0–100.
        const liveW = spot
          ? windScoreForWindow(forecast, c.depart, flexTripLen, spot.id, rideableThreshold, sportMode)
          : null;
        const windPct = liveW != null ? liveW : Math.min(100, (c.hoursPerDay / 10) * 100);
        const roi = windPct / amount;
        // Higher ROI wins; on an ROI tie (flat/zero wind) the cheaper day wins.
        if (roi > bestRoi + EPS || (Math.abs(roi - bestRoi) <= EPS && amount < bestPrice)) {
          bestRoi = roi;
          bestPrice = amount;
          best = { depart: c.depart, returnDate: c.returnDate };
        }
      }
      if (best) m.set(destId, best);
    }
    return m;
  }, [
    candidateWindowsByDestination,
    airportByDestination,
    spotByDestination,
    forecasts,
    flexTripLen,
    rideableThreshold,
    sportMode,
    liftedPrices,
    origin,
    maxStops,
  ]);

  // Resolver: per-destination dates in flex, global fallback in fixed.
  // EVERY consumer of "what depart/return to use for this destination"
  // must go through here — otherwise the priceRoutes batch and the card
  // lookup diverge, the routeKey mismatches, and the card silently
  // double-fetches under a stale key. (Took an evening to track that
  // exact failure mode the first time around.)
  //   1. best-ROI priced candidate week (once prices land),
  //   2. windiest bookable candidate week (pre-price fallback, flex mode),
  //   3. global trip window (fixed-date mode / bare URL).
  const windowForDestination = useCallback(
    (destId: string): { depart: string; returnDate: string } => {
      const best = bestWindowByDestination.get(destId);
      if (best) return best;
      // Pre-price fallback: the STARRED window (same one the card's wind %
      // and floor were computed on), so advertised dates = scored dates
      // until real prices pick the ROI winner above.
      const starred = flexStarWindowByDest.get(destId);
      if (starred) return starred;
      const candidates = candidateWindowsByDestination.get(destId);
      if (candidates && candidates.length > 0) {
        return { depart: candidates[0].depart, returnDate: candidates[0].returnDate };
      }
      return { depart: effectiveDepart, returnDate: effectiveReturn };
    },
    [bestWindowByDestination, flexStarWindowByDest, candidateWindowsByDestination, effectiveDepart, effectiveReturn],
  );

  // PriceRegistry subscription: per-card useFlightPrice calls (in DestinationCard)
  // broadcast their resolved prices here, giving the parent visibility into
  // prices that the batch hasn't fetched yet (e.g. cards beyond the initial
  // visible slice). The bestPrice sort comparator reads this map. Cards
  // register under destination.id (not spot.id) so destination-level sorts
  // see one canonical price per cluster.
  const priceMap = usePriceRegistry();

  // Riding-time % per spot — single source of truth for both the sort and
  // the per-card `ridePctOverride`. Without this hoist, the sort and the
  // displayed stars could disagree and the visible list would jump
  // (e.g. 2.6★ → 3.1★ → 2.7★) instead of monotonically decreasing.
  //
  // Two modes (the source is decided upstream in climatologySpots, which only
  // attaches a live forecast — clipped to the trip window — to spots whose full
  // trip fits inside the 14-day horizon):
  //   - No forecast attached → climatology spot (trip beyond horizon, or data
  //     missing): use the synthesized historical kiteableDaysPct.
  //   - Forecast attached → in-horizon: trust the LIVE forecast over the trip
  //     window. (A dead-calm forecast must NOT keep a high historical rating —
  //     the reported "63% history but 2 kt forecast, ranked #1" bug.)
  const ridePctOf = useCallback((s: RankedSpot): number => {
    // No live forecast attached → climatology spot (trip is beyond the 14-day
    // horizon, or data missing). Use its synthesized historical %.
    if (s.forecast.length === 0) return s.kiteableDaysPct ?? 0;
    // Live forecast present. In flex mode we only attach a live forecast to
    // spots whose trip falls inside the 14-day horizon (see climatologySpots),
    // so the forecast covers the actual travel window — trust it fully, same as
    // fixed-date mode. (Previously blended 60% climatology + 40% live in flex,
    // which let a dead-calm 2-week forecast keep a high historical rating and
    // rank #1 — the reported "63% history but 2 kt forecast" bug.)
    return kiteableHoursPct(s.forecast, rideableThreshold);
  }, [rideableThreshold]);

  // Keep the spot-level order wind-led and stable. Price-dependent sorting is
  // applied once, after spots have been aggregated into destinations, where
  // there is exactly one displayed fare per row. Sorting spots by streaming
  // prices caused both visible reshuffles and inconsistent cluster winners.
  const sortedSpots = useMemo(() => {
    const list = activeSpots.filter(matchesFilters);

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

    return list.sort((a, b) => {
      const reachable = reachabilityCompare(a, b);
      if (reachable !== 0) return reachable;
      const aPct = ridePctOf(a);
      const bPct = ridePctOf(b);
      if (aPct !== bPct) return bPct - aPct;
      if (Math.abs(b.peakWindSpeedKts - a.peakWindSpeedKts) > 0.5) {
        return b.peakWindSpeedKts - a.peakWindSpeedKts;
      }
      if (b.avgWindSpeedKts !== a.avgWindSpeedKts) {
        return b.avgWindSpeedKts - a.avgWindSpeedKts;
      }
      return a.spot.name.localeCompare(b.spot.name);
    });
    // matchesFilters closes over searchParams-derived values (destType,
    // destValue, etc.); listing them all would bloat the deps list. The
    // searchParams ref is stable per navigation so referencing it is enough
    // to re-sort when filters change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeSpots, sortMode, ridePctOf, originRef]);

  // Single-spot flex: sort the per-window options by current sortMode.
  // Each option's price is looked up via liftedPrices using routeKey
  // (which includes depart) — so N options of the same destination
  // still resolve to N distinct prices. The PriceRegistry collapses to
  // one entry per destinationId in this mode (multiple cards register
  // under the same id and the last writer wins), but we don't read it
  // here — liftedPrices is the canonical source for the bestPrice sort.
  const sortedSingleSpotOptions = useMemo(() => {
    if (!isSingleSpotFlex || !singleSpotForFlex || singleSpotFlexOptions.length === 0) {
      return [] as SpotBestMonth[];
    }
    // Per-date-option price + discount (vs the route's 90-day typical). These
    // are date options for ONE spot, so they share a destination — absolute
    // price IS a meaningful differentiator between dates (unlike across
    // destinations), and discountPct is per-date (each date's price vs the
    // route median). Mirrors the same deal-vs-typical semantics as the
    // destination list.
    const infoFor = (opt: SpotBestMonth): { amount: number | null; discountPct: number } | null => {
      if (!origin) return null;
      const k = routeKey({
        origin,
        destination: singleSpotForFlex.nearestAirport,
        depart: opt.departISO,
        returnDate: opt.returnISO,
        maxStops,
      });
      const v = liftedPrices.get(k);
      if (!v) return null;
      const n = parseFloat(v.amount);
      return { amount: Number.isFinite(n) ? n : null, discountPct: v.discountPct ?? 0 };
    };
    const opts = [...singleSpotFlexOptions];
    switch (sortMode) {
      case "windOnly":
        return opts.sort((a, b) => b.hoursPerDay - a.hoursPerDay);
      case "bestPrice":
        return opts.sort((a, b) => {
          const ia = infoFor(a);
          const ib = infoFor(b);
          const pa = ia?.amount ?? Number.POSITIVE_INFINITY;
          const pb = ib?.amount ?? Number.POSITIVE_INFINITY;
          if (pa !== pb) return pa - pb;
          return b.hoursPerDay - a.hoursPerDay;
        });
      case "windValue":
      default:
        return opts.sort((a, b) => {
          const ia = infoFor(a);
          const ib = infoFor(b);
          const va = ia?.amount ? (a.hoursPerDay * flexTripLen / ia.amount) * 100 : null;
          const vb = ib?.amount ? (b.hoursPerDay * flexTripLen / ib.amount) * 100 : null;
          if (va == null && vb != null) return 1;
          if (va != null && vb == null) return -1;
          if (va != null && vb != null && va !== vb) return vb - va;
          const pa = ia?.amount ?? Number.POSITIVE_INFINITY;
          const pb = ib?.amount ?? Number.POSITIVE_INFINITY;
          if (pa !== pb) return pa - pb;
          return b.hoursPerDay - a.hoursPerDay;
        });
    }
  }, [
    isSingleSpotFlex,
    singleSpotForFlex,
    singleSpotFlexOptions,
    sortMode,
    liftedPrices,
    origin,
    maxStops,
    flexTripLen,
  ]);

  // Phase 03.3: aggregate per-spot ranking into per-destination cards, then
  // apply the literal metric promised by the selected sort control.
  const rankedDestinations = useMemo(() => {
    const aggregated = aggregateSpotsByDestination(sortedSpots);
    // Dedupe destinations that resolve to the SAME commercial hub — they'd
    // otherwise render as two cards showing the identical flight/price (e.g.
    // Bonaire's spots route via AUA, so Bonaire + Aruba are literally the same
    // YUL→AUA flight). Keep the higher-ranked one (aggregated already follows
    // the user's sort), drop the same-hub duplicate.
    const seenHub = new Set<string>();
    const list = aggregated.filter((d) => {
      const hub = representativeAirport(d.destination);
      if (seenHub.has(hub)) return false;
      seenHub.add(hub);
      return true;
    });
    const tripDaysForSort = isFlexMode ? flexTripLen : tripDays;
    const priceOf = (r: (typeof list)[number]): number | null => {
      if (!origin) return null;
      const w = windowForDestination(r.destination.id);
      const key = routeKey({
        origin,
        destination: representativeAirport(r.destination),
        depart: w.depart,
        returnDate: w.returnDate,
        maxStops,
      });
      const quote = liftedPrices.get(key);
      if (quote) {
        const amount = parseFloat(quote.amount);
        return Number.isFinite(amount) ? amount : null;
      }
      const registered = priceMap.get(r.destination.id);
      return typeof registered === "number" ? registered : null;
    };
    const sorted = [...list].sort((a, b) =>
      compareDealMetrics(
        sortMode,
        {
          id: a.destination.id,
          name: a.best.spot.name,
          ridePct: ridePctOf(a.best),
          tripDays: tripDaysForSort,
          price: priceOf(a),
        },
        {
          id: b.destination.id,
          name: b.best.spot.name,
          ridePct: ridePctOf(b.best),
          tripDays: tripDaysForSort,
          price: priceOf(b),
        },
      ),
    );

    // Wind-quality tiering for Most Wind only: strong-wind destinations
    // (riding-time % ≥ floor) stay at the top. Best Value uses its literal
    // rideable-hours-per-100 order without this additional partition.
    if (minWind == null && minRide == null && sortMode === "windOnly") {
      // strong (≥60%) first, then decent (≥40%); genuinely low-wind spots
      // (<40%) are dropped entirely so they never pad the visible list — this
      // also kills the proximity-rescue that pulled nearby low-wind spots (e.g.
      // Îles-de-la-Madeleine) into the top slots when flight prices were null.
      const strong: typeof sorted = [];
      const decent: typeof sorted = [];
      for (const r of sorted) {
        const rp = ridePctOf(r.best);
        if (rp >= DEALS_DEFAULT_WIND_FLOOR_PCT) strong.push(r);
        else if (rp >= DEALS_MIN_VISIBLE_WIND_PCT) decent.push(r);
      }
      const survivors = [...strong, ...decent];
      // Safety net: only when NOTHING clears the floor does the raw sorted
      // list render (page never blank). Any nonzero survivor set stands on
      // its own — falling back at <3 let priced sub-40% spots outrank
      // strong-wind destinations whose prices hadn't settled.
      return survivors.length > 0 ? survivors : sorted;
    }
    return sorted;
  }, [
    sortedSpots,
    sortMode,
    priceMap,
    ridePctOf,
    minWind,
    minRide,
    isFlexMode,
    flexTripLen,
    tripDays,
    origin,
    windowForDestination,
    maxStops,
    liftedPrices,
  ]);

  // Freeze the visible order while quote waves stream in, then apply one
  // intentional price-aware reorder once every visible fare has resolved
  // (the commit effect lives below visibleFareCoverage). In-between arrivals
  // update card details without making the list jump under the pointer.
  const rankingContextSig = `${origin}|${departStr}|${returnStr}|${sportMode}|${sortMode}|${maxStops ?? ""}`;
  const [stableDestinationIds, setStableDestinationIds] = useState<string[]>([]);
  const [rankingCommitted, setRankingCommitted] = useState(false);
  useEffect(() => {
    setStableDestinationIds([]);
    setRankingCommitted(false);
  }, [rankingContextSig]);
  useEffect(() => {
    if (rankedDestinations.length === 0) return;
    setStableDestinationIds((current) =>
      current.length > 0 ? current : rankedDestinations.map((r) => r.destination.id),
    );
  }, [rankedDestinations]);
  const sortedDestinations = useMemo(() => {
    if (stableDestinationIds.length === 0) return rankedDestinations;
    const position = new Map(stableDestinationIds.map((id, i) => [id, i]));
    return [...rankedDestinations].sort((a, b) => {
      const ai = position.get(a.destination.id) ?? Number.POSITIVE_INFINITY;
      const bi = position.get(b.destination.id) ?? Number.POSITIVE_INFINITY;
      return ai - bi;
    });
  }, [rankedDestinations, stableDestinationIds]);

  // Flight-dependent filters live at the list level so ranks, counts, and
  // pagination describe exactly what is rendered. Unresolved quotes remain
  // visible with a skeleton; a resolved unavailable/violating quote is removed.
  const filteredDestinations = useMemo(() => {
    if (maxPriceUsd == null && maxDurationHrs == null) return sortedDestinations;
    return sortedDestinations.filter((ranked) => {
      if (!origin) return true;
      const w = windowForDestination(ranked.destination.id);
      const key = routeKey({
        origin,
        destination: representativeAirport(ranked.destination),
        depart: w.depart,
        returnDate: w.returnDate,
        maxStops,
      });
      return passesFlightResultFilters(liftedPrices.has(key), liftedPrices.get(key), {
        maxPriceUsd,
        maxDurationHrs,
      });
    });
  }, [
    sortedDestinations,
    maxPriceUsd,
    maxDurationHrs,
    origin,
    windowForDestination,
    maxStops,
    liftedPrices,
  ]);

  // How many leading destinations clear the wind floor. sortedDestinations is
  // already strong-first (the partition above), so this is the length of the
  // strong run. The floor applies only to Most Wind; Most Wind Per Dollar must
  // remain a strict descending list of the displayed Wind Value.
  const strongCount = useMemo(() => {
    if (minWind != null || minRide != null || sortMode !== "windOnly") {
      return filteredDestinations.length;
    }
    let n = 0;
    for (const r of filteredDestinations) {
      if (ridePctOf(r.best) >= DEALS_DEFAULT_WIND_FLOOR_PCT) n++;
    }
    return n;
  }, [filteredDestinations, minWind, minRide, sortMode, ridePctOf]);

  // OBS-02: log the top-3 of the list the page actually RENDERS, with the
  // same ridePct the cards display. Logging any upstream pool here makes the
  // console contradict the page — which misdirected a ranking-bug hunt once.
  // Prices may not have arrived yet, so the score is wind-only until they do.
  useEffect(() => {
    if (filteredDestinations.length === 0) return;
    filteredDestinations.slice(0, 3).forEach((r, i) => {
      const ridePct = Math.round(ridePctOf(r.best));
      const score = calculateWindDealScore({ ridePct, flightCost: null });
      console.log(
        `[deals][OBS-02] rank=${i + 1} spot=${r.best.spot.name} windScore=${r.best.windScore} ridePct=${ridePct} windValueStars=${score.displayStars}`
      );
    });
  }, [filteredDestinations, ridePctOf]);

  // Hard page-1 wind floor: until the user pages past the first stride, render
  // only the strong-wind destinations — so a sub-floor spot (e.g. 40% riding
  // time) can never fill a top slot when fewer than a full page clear the
  // floor. Marginal spots reveal on the first "Load more" (and stay reachable;
  // the Load-more button keys off filteredSpots.length, not this). Bypassed
  // when nothing clears the floor so the page is never blank.
  const pageLimit = useMemo(() => {
    if (visibleCount > PAGINATION_STRIDE || strongCount === 0) return visibleCount;
    return Math.min(visibleCount, strongCount);
  }, [visibleCount, strongCount]);

  const visibleFareCoverage = useMemo(() => {
    const visible = filteredDestinations.slice(0, pageLimit);
    if (!origin) return { done: 0, target: visible.length };
    let done = 0;
    for (const ranked of visible) {
      const w = windowForDestination(ranked.destination.id);
      const key = routeKey({
        origin,
        destination: representativeAirport(ranked.destination),
        depart: w.depart,
        returnDate: w.returnDate,
        maxStops,
      });
      if (liftedPrices.has(key)) done += 1;
    }
    return { done, target: visible.length };
  }, [filteredDestinations, pageLimit, origin, windowForDestination, maxStops, liftedPrices]);

  // Commit the one price-aware re-rank only once EVERY visible card's fare has
  // resolved (real price or explicit null). Committing on the first settled
  // wave froze the order with 3 of 10 prices known, so "Lowest Fare" showed
  // wind order for the late-wave cards. With no origin, coverage never
  // completes and the list correctly stays in wind order.
  useEffect(() => {
    if (rankingCommitted || pricesLoading || !origin) return;
    if (
      visibleFareCoverage.target === 0 ||
      visibleFareCoverage.done < visibleFareCoverage.target
    ) return;
    setStableDestinationIds(rankedDestinations.map((r) => r.destination.id));
    setRankingCommitted(true);
  }, [rankingCommitted, pricesLoading, origin, visibleFareCoverage, rankedDestinations]);

  // Background pricing progress for wave scheduling. This never blocks cards.
  const priceProgress = useMemo(() => {
    if (!origin) return { done: 0, target: 0 }; // no origin = no flight calls
    const keys = priceRoutes.map((r) => routeKey({ ...r, maxStops }));
    const done = keys.filter((k) => liftedPrices.has(k)).length;
    return { done, target: keys.length };
  }, [origin, priceRoutes, liftedPrices, maxStops]);

  // Used by the background wave scheduler. It does not gate result rendering:
  // wind cards are useful before a fare exists.
  const allKeysDone =
    priceProgress.target > 0 && priceProgress.done === priceProgress.target;

  // Gate only on wind. Flight prices fill progressively inside each card.
  //
  // TRIP-CONTEXT LATCH: once the gate first opens (loader becomes hideable),
  // stay open until the user changes fundamental trip context (airport,
  // dates, sport mode). Within a given context the latch prevents flicker —
  // `loading` from useWindData can reset when visibleIds churns; once cards
  // have appeared for this trip context, do not replace them with a loader.
  // Across context changes the trip is materially different: wind + price
  // batches refire from scratch, so re-arm the latch and show the loader
  // again (the airport-swap case — without this reset the user just sees
  // cards quietly shuffle with no indication that data is reloading).
  // Filter changes (water, skill, min wind, dest scope) intentionally do
  // NOT reset — those are client-side filters with no fetches behind them.
  const tripContextSig = `${origin ?? ""}|${departStr}|${returnStr}|${sportMode}`;
  const searchStartedAtRef = useRef(0);
  const firstResultsMeasuredRef = useRef(false);
  const firstPriceMeasuredRef = useRef(false);
  const allPricesMeasuredRef = useRef(false);
  useEffect(() => {
    searchStartedAtRef.current = performance.now();
    firstResultsMeasuredRef.current = false;
    firstPriceMeasuredRef.current = false;
    allPricesMeasuredRef.current = false;
  }, [tripContextSig]);
  useEffect(() => {
    if (loading || filteredDestinations.length === 0 || firstResultsMeasuredRef.current) return;
    firstResultsMeasuredRef.current = true;
    console.log(`[deals] search_to_first_results_ms=${Math.round(performance.now() - searchStartedAtRef.current)}`);
  }, [loading, filteredDestinations.length]);
  useEffect(() => {
    if (visibleFareCoverage.done < 1 || firstPriceMeasuredRef.current) return;
    firstPriceMeasuredRef.current = true;
    console.log(`[deals] search_to_first_price_ms=${Math.round(performance.now() - searchStartedAtRef.current)}`);
  }, [visibleFareCoverage.done]);
  useEffect(() => {
    if (
      visibleFareCoverage.target === 0 ||
      visibleFareCoverage.done !== visibleFareCoverage.target ||
      allPricesMeasuredRef.current
    ) return;
    allPricesMeasuredRef.current = true;
    console.log(`[deals] all_visible_prices_settled_ms=${Math.round(performance.now() - searchStartedAtRef.current)}`);
  }, [visibleFareCoverage.done, visibleFareCoverage.target]);
  const rawShow = loading;
  const [hasRevealed, setHasRevealed] = useState(false);
  useEffect(() => {
    setHasRevealed(false);
  }, [tripContextSig]);
  useEffect(() => {
    if (!hasRevealed && !rawShow) setHasRevealed(true);
  }, [hasRevealed, rawShow]);
  const showLoader = useMinDuration(!hasRevealed && rawShow, 400);

  // Reset pagination when filters or sort change — otherwise a user who
  // scrolled deep on a big list silently keeps that many showing after a
  // new search.
  // Reset must also fire on a fundamental search change (origin, dates, mode) —
  // not just result count. Changing origin or dates commonly leaves
  // sortedDestinations.length unchanged, which would otherwise leave the cold
  // cursor parked at a prior wide value (e.g. 20 after a Load More) and fan the
  // whole set out at once on the next fixed-date search. departStr/returnStr
  // also cover the flex↔fixed transition.
  useEffect(() => {
    setVisibleCount(PAGINATION_STRIDE);
    setColdPricedCount(COLD_PRICE_WAVE);
  }, [sortedDestinations.length, sortMode, origin, departStr, returnStr]);

  // Cold-window wave advance: release the next COLD_PRICE_WAVE destinations to
  // the live path once the current wave is done, then wait a cooldown so
  // consecutive waves stay inside Duffel's ~10-15/min budget. Three guards make
  // this safe:
  //   (1) priceRoutes must have CAUGHT UP to the current cursor — otherwise a
  //       visibleCount jump (Load More 10→20) would let the cursor skip a wave
  //       (10→16→20) while priceRoutes still lagged, releasing two waves at once.
  //   (2) advance on pricesSettled OR allKeysDone — the batch hook can leave
  //       `settled` false forever on same-length route churn (bestPrice sort
  //       promoting a card mid-flight); allKeysDone (every current route
  //       committed) keeps the waves progressing in that case.
  //   (3) the COLD_WAVE_COOLDOWN_MS timer spaces the waves. Cleaned up on any
  //       dep change so a superseded wave never advances.
  // Terminates when the cursor reaches visibleCount.
  useEffect(() => {
    const advance = shouldAdvanceColdWave({
      isFlexMode,
      coldPricedCount,
      visibleCount,
      destinationCount: sortedDestinations.length,
      priceRoutesLen: priceRoutes.length,
      pricesSettled,
      allKeysDone,
    });
    if (!advance) return;
    const id = setTimeout(() => {
      setColdPricedCount((n) => advanceColdCursor(n, visibleCount));
    }, COLD_WAVE_COOLDOWN_MS);
    return () => clearTimeout(id);
  }, [
    isFlexMode,
    pricesSettled,
    allKeysDone,
    priceRoutes.length,
    coldPricedCount,
    visibleCount,
    sortedDestinations.length,
  ]);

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

    // Single-spot flex: ONE destination, N depart dates. Fan out the
    // batch by depart so the user sees a price-vs-wind matrix for the
    // one spot they've committed to. routeKey already includes depart,
    // so each window gets a distinct cache entry.
    let next: PriceRoute[];
    if (isSingleSpotFlex && singleSpotForFlex && singleSpotFlexOptions.length > 0) {
      // spot.nearestAirport is already the commercial hub (rewritten at
      // ingest in destinations.ts — see commercialHubFor). No need to
      // re-derive via representativeAirport for a single spot.
      const destAirport = singleSpotForFlex.nearestAirport;
      next = singleSpotFlexOptions
        .map((opt) => ({
          origin,
          destination: destAirport,
          depart: opt.departISO,
          returnDate: opt.returnISO,
        }))
        .sort((a, b) => a.depart.localeCompare(b.depart));
    } else if (isMonthFlex && !tpMonthReady) {
      // Month-flex: hold the fan-out until the TP month sweep resolves.
      // Pricing the placeholder Saturday anchors first would double-fetch —
      // every key changes the moment the real TP dates replace them.
      next = [];
    } else {
      // Fetch prices only for the currently visible destinations. When the user
      // clicks "Load more" the effect re-fires with a larger visibleCount.
      // Cap the fan-out at coldPricedCount so a cold-origin miss cannot burst
      // through the provider budget; the cursor advances in background waves.
      const priceLimit = coldPriceLimit(isFlexMode, visibleCount, coldPricedCount);
      next = sortedDestinations
        .slice(0, priceLimit)
        .flatMap((r) => {
          const destination = representativeAirport(r.destination);
          // Flex mode: fan out the ≤3 candidate windows so
          // bestWindowByDestination can pick the cheapest-with-best-wind one.
          // Every destination prices ALL its candidates — the set is ≤3 and
          // price-INDEPENDENT, so the route list stays stable as prices stream
          // in (no refetch loop) and matches the warmed L2 keys.
          // Fixed mode (no candidates): the single global trip window.
          const candidates = candidateWindowsByDestination.get(r.destination.id);
          if (candidates && candidates.length > 0) {
            return candidates.map((c) => ({
              origin,
              destination,
              depart: c.depart,
              returnDate: c.returnDate,
            }));
          }
          return [
            {
              origin,
              destination,
              depart: effectiveDepart,
              returnDate: effectiveReturn,
            },
          ];
        })
        .sort(
          (a, b) =>
            a.destination.localeCompare(b.destination) ||
            a.depart.localeCompare(b.depart),
        );
    }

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
  }, [
    sortedDestinations,
    origin,
    candidateWindowsByDestination,
    effectiveDepart,
    effectiveReturn,
    visibleCount,
    isFlexMode,
    isMonthFlex,
    tpMonthReady,
    coldPricedCount,
    isSingleSpotFlex,
    singleSpotForFlex,
    singleSpotFlexOptions,
  ]);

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
                  <span className="text-white ml-2">
                    · {tripDays} {tripDays === 1 ? "night" : "nights"}
                  </span>
                </p>
              ) : null}

              <div className="flex flex-wrap justify-center gap-2 mb-5 text-xs text-on-surface-variant">
                <span className="rounded-md bg-surface-container-high/70 px-2.5 py-1.5">
                  {isFlexMode ? `Flexible · ${flexTripLen} days` : `Fixed dates · ${tripDays} nights`}
                </span>
                <span className="rounded-md bg-surface-container-high/70 px-2.5 py-1.5">
                  {destType === "world" || !destValue
                    ? "Worldwide"
                    : `${destType.charAt(0).toUpperCase()}${destType.slice(1)} · ${destValue}`}
                </span>
                {activeFilterCount > 0 && (
                  <span className="rounded-md bg-primary/10 px-2.5 py-1.5 text-primary">
                    {activeFilterCount} active {activeFilterCount === 1 ? "filter" : "filters"}
                  </span>
                )}
              </div>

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
              </div>
            </div>
          </div>
        </section>

        {/* Sort + Filters row — single row containing sort modes + an
            interactive Filters popover. The "Get notified" button moved
            out (will become a global popup later); active filters are
            now editable in-place via the popover instead of read-only. */}
        <div className="px-6 md:px-12 my-8 max-w-6xl mx-auto w-full">
          <span className="text-[10px] uppercase tracking-widest font-bold text-on-surface block mb-3">
            Sort By
          </span>
          {/* Mobile: 2×2 grid (3 sort + 1 filter). sm+: single flex row. */}
          <div className="grid grid-cols-2 sm:flex sm:flex-wrap gap-2 sm:items-center">
            {SORT_OPTIONS.map((opt) => (
              <button
                key={opt.value}
                onClick={() => handleSortChange(opt.value)}
                className={`px-4 py-2.5 sm:py-2 rounded-lg text-[10px] font-bold tracking-widest uppercase transition-all flex items-center justify-center sm:justify-start gap-1.5 border ${
                  sortMode === opt.value
                    ? "border-2 border-primary bg-primary text-on-primary shadow-md shadow-primary/25"
                    : "border-primary/40 bg-surface-container-highest/20 text-on-surface-variant hover:border-primary/60 hover:bg-primary/5"
                }`}
              >
                <span className="material-symbols-outlined text-sm">
                  {opt.icon}
                </span>
                {opt.label}
              </button>
            ))}

            {/* Filters trigger + popover — 4th cell in the 2-col mobile grid. */}
            <div className="relative" ref={filtersWrapperRef}>
              <button
                type="button"
                onClick={() => setFiltersOpen((v) => !v)}
                className={`w-full sm:w-auto inline-flex items-center justify-center sm:justify-start gap-2 px-4 py-2.5 sm:py-2 rounded-lg text-[10px] font-bold tracking-widest uppercase transition-all border ${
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

              {/* Mobile backdrop */}
              {filtersOpen && (
                <div
                  className="sm:hidden fixed inset-0 z-[29] bg-black/50"
                  onClick={() => setFiltersOpen(false)}
                  aria-hidden="true"
                />
              )}

              {filtersOpen && (
                <div
                  role="dialog"
                  aria-label="Adjust filters"
                  className="
                    fixed bottom-0 inset-x-0 z-30 rounded-t-2xl
                    sm:absolute sm:bottom-auto sm:inset-x-auto sm:right-0 sm:top-[calc(100%+8px)] sm:w-80 sm:rounded-2xl
                    bg-surface-container-high border border-outline-variant/30 shadow-2xl
                    max-h-[85vh] sm:max-h-none overflow-y-auto
                    flex flex-col gap-5 p-5
                  "
                >
                  {/* Drag handle (mobile only) */}
                  <div className="sm:hidden flex justify-center -mt-1 mb-1">
                    <div className="w-10 h-1 rounded-full bg-outline-variant/60" />
                  </div>

                  {/* Destination scope — same dest_type/dest URL params the
                      header search bar's picker writes, so either control
                      can set/clear it. Value select swaps options based on
                      the chosen type; World has no second select. */}
                  <FilterGroup label="Destination">
                    <div className="flex flex-col gap-2 w-full">
                      <select
                        value={destType}
                        onChange={(e) => setDestination(e.target.value, "")}
                        className="bg-surface-container border border-outline-variant/40 rounded-md px-2 py-1.5 text-sm font-medium text-on-surface outline-none focus:border-primary w-full"
                      >
                        <option value="world">Worldwide</option>
                        <option value="region">Region</option>
                        <option value="country">Country</option>
                        <option value="spot">Spot</option>
                      </select>
                      {destType === "region" && (
                        <select
                          value={destValue}
                          onChange={(e) => setDestination("region", e.target.value)}
                          className="bg-surface-container border border-outline-variant/40 rounded-md px-2 py-1.5 text-sm text-on-surface outline-none focus:border-primary w-full"
                        >
                          <option value="">Any region</option>
                          {REGIONS.map((r) => (
                            <option key={r} value={r}>{r}</option>
                          ))}
                        </select>
                      )}
                      {destType === "country" && (
                        <select
                          value={destValue}
                          onChange={(e) => setDestination("country", e.target.value)}
                          className="bg-surface-container border border-outline-variant/40 rounded-md px-2 py-1.5 text-sm text-on-surface outline-none focus:border-primary w-full"
                        >
                          <option value="">Any country</option>
                          {countries.map((c) => (
                            <option key={c} value={c}>{c}</option>
                          ))}
                        </select>
                      )}
                      {destType === "spot" && (
                        <select
                          value={destValue}
                          onChange={(e) => setDestination("spot", e.target.value)}
                          className="bg-surface-container border border-outline-variant/40 rounded-md px-2 py-1.5 text-sm text-on-surface outline-none focus:border-primary w-full"
                        >
                          <option value="">Any spot</option>
                          {spotNames.map((s) => (
                            <option key={s.id} value={s.id}>{s.name} ({s.country})</option>
                          ))}
                        </select>
                      )}
                    </div>
                  </FilterGroup>

                  {/* Trip dates with flex duration chips */}
                  <FilterGroup label="Trip dates">
                    <div className="flex flex-col gap-3 w-full">
                      {/* Duration chips — flex mode */}
                      <div>
                        <span className="text-[10px] uppercase font-bold text-on-surface-variant/70 tracking-widest block mb-1.5">
                          Duration
                        </span>
                        <div className="flex flex-wrap gap-1.5">
                          {[
                            { label: "Flex", days: null },
                            { label: "3 days", days: 3 },
                            { label: "5 days", days: 5 },
                            { label: "7 days", days: 7 },
                            { label: "10 days", days: 10 },
                            { label: "14 days", days: 14 },
                          ].map(({ label, days }) => {
                            const isFlexChip = days === null;
                            const active = isFlexChip
                              ? !departStr && !returnStr && !tripLenParam
                              : tripLenParam === String(days) && !departStr && !returnStr;
                            return (
                              <FilterChip
                                key={label}
                                active={active}
                                onClick={() =>
                                  pushParams((p) => {
                                    p.delete("depart");
                                    p.delete("return");
                                    p.delete("date_mode");
                                    if (days) p.set("trip_len", String(days));
                                    else p.delete("trip_len");
                                  })
                                }
                              >
                                {label}
                              </FilterChip>
                            );
                          })}
                        </div>
                        {!departStr && !returnStr && (
                          <p className="text-[10px] text-on-surface-variant/50 mt-1.5">
                            {tripLenParam
                              ? `Showing best ${tripLenParam}-day windows in the next 6 months`
                              : "Showing best 7-day windows (default)"}
                          </p>
                        )}
                      </div>

                      {/* Specific date override */}
                      <div>
                        <span className="text-[10px] uppercase font-bold text-on-surface-variant/70 tracking-widest block mb-1.5">
                          Specific dates (optional)
                        </span>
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
                            className="mt-1.5 self-start text-[11px] font-bold uppercase tracking-wider text-on-surface-variant hover:text-primary transition-colors"
                          >
                            Clear dates (use flex)
                          </button>
                        )}
                      </div>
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

                  <FilterGroup label="Min riding time">
                    {[
                      { label: "Any", value: null },
                      { label: "30%+", value: 30 },
                      { label: "50%+", value: 50 },
                      { label: "70%+", value: 70 },
                    ].map(({ label, value }) => {
                      const active = (minRide ?? null) === value;
                      return (
                        <FilterChip
                          key={label}
                          active={active}
                          onClick={() => setMinRide(value)}
                        >
                          {label}
                        </FilterChip>
                      );
                    })}
                  </FilterGroup>

                  <FilterGroup label="Max stops">
                    <select
                      value={maxStops ?? ""}
                      onChange={(e) =>
                        setMaxStops(e.target.value ? Number(e.target.value) : null)
                      }
                      className="bg-surface-container border border-outline-variant/40 rounded-md px-2 py-1.5 text-sm font-medium text-on-surface outline-none focus:border-primary w-full"
                    >
                      <option value="">Any</option>
                      <option value="0">Non-stop</option>
                      <option value="1">1 stop</option>
                      <option value="2">2 stops</option>
                    </select>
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
                            p.delete("max_stops");
                            p.delete("max_dur");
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

        {!showLoader && origin && filteredDestinations.length > 0 && (
          <div className="max-w-6xl mx-auto px-6 md:px-12 mb-4" aria-live="polite">
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-surface-container-low/70 px-4 py-3 text-sm text-on-surface-variant">
              <span>
                <strong className="font-semibold text-on-surface">
                  Live fares for {visibleFareCoverage.done} of {visibleFareCoverage.target} destinations
                </strong>
                {visibleFareCoverage.done < visibleFareCoverage.target
                  ? " · checking more in the background"
                  : " · visible comparison set complete"}
              </span>
              <details className="group text-right">
                <summary className="cursor-pointer list-none text-primary font-semibold underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary rounded">
                  How ranking works
                </summary>
                <p className="mt-2 max-w-xl text-left text-sm leading-relaxed text-on-surface-variant">
                  Riding time is the share of daylight hours forecast at or above your rideable wind threshold. Best value is predicted rideable hours per 100 units of your selected currency. Lowest fare compares current round-trip prices.
                </p>
              </details>
            </div>
          </div>
        )}

        {/* Quiver-tuned threshold indicator — shows when gear drives the
            rideableThreshold (not a manual min_wind filter override). */}
        {quiverMinWind != null && minWind == null && (
          <div className="max-w-6xl mx-auto px-6 md:px-12 mb-2">
            <span className="inline-flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-widest text-primary/70">
              <span className="material-symbols-outlined text-[12px] leading-none">air</span>
              Tuned for your quiver · {quiverMinWind}+ kts
            </span>
          </div>
        )}

        {/* Date Optimizer — single-spot flex only, requires a known origin.
            Sits above the destination card grid so users see priced
            weekly windows first, then can fall back to the broader card
            view. Partner-requested: "Flex dates + one spot didn't work
            — should be top 10 cheapest dates + best wind for SAME spot." */}
        {isSingleSpotFlex && singleSpotForFlex && origin && !showLoader && (
          <div className="px-6 md:px-12 max-w-6xl mx-auto w-full mb-6">
            <div className="flex items-center gap-3 mb-3">
              <span className="material-symbols-outlined text-primary">tune</span>
              <h3 className="font-headline text-2xl font-bold uppercase tracking-tight">
                Best Windows for {singleSpotForFlex.name}
              </h3>
            </div>
            <DateOptimizer
              spot={singleSpotForFlex}
              tripLenDays={flexTripLen}
              origin={origin}
              currency={currency}
            />
          </div>
        )}

        {/* Results — single column at every breakpoint. Two columns on
            wide screens forced the eye to ping-pong; one column reads
            top-to-bottom and gives each card more visual weight. */}
        <div className="px-6 md:px-12 max-w-6xl mx-auto w-full">
          <div className="grid grid-cols-1 gap-4">
            {showLoader ? (
              <div className="min-h-[480px] flex items-center justify-center px-6">
                <div className="w-full max-w-sm">
                  <ProgressBar
                    indeterminate
                    label="Checking wind conditions…"
                  />
                </div>
              </div>
            ) : isSingleSpotFlex && singleSpotForFlex && filteredDestinations[0] ? (
              // Single-spot flex render path: N cards for the SAME
              // destination, one per candidate month window. Each card
              // gets per-window depart/return and a "Month YYYY" badge
              // (no "Best in" prefix — every card IS a candidate, the
              // sort order is the "best" signal).
              sortedSingleSpotOptions.slice(0, visibleCount).map((opt, i) => {
                const k = origin
                  ? routeKey({
                      origin,
                      destination: singleSpotForFlex.nearestAirport,
                      depart: opt.departISO,
                      returnDate: opt.returnISO,
                      maxStops,
                    })
                  : null;
                const injected = k && liftedPrices.has(k)
                  ? liftedPrices.get(k) ?? null
                  : undefined;
                // Per-window ride pct: each card displays its OWN month's
                // climatology, not a global average. Same 10-hour daylight
                // denominator as climatologySpots so the percentages line
                // up with the multi-spot flex view.
                const DAYLIGHT_KITE_HOURS = 10;
                const pct = Math.min(100, (opt.hoursPerDay / DAYLIGHT_KITE_HOURS) * 100);
                return (
                  <DestinationCard
                    key={opt.departISO}
                    ranked={filteredDestinations[0]}
                    tripDays={flexTripLen}
                    rank={i + 1}
                    sortMode={sortMode}
                    origin={origin}
                    depart={opt.departISO}
                    returnDate={opt.returnISO}
                    maxStops={maxStops}
                    injectedPrice={injected}
                    inBatch={!!origin}
                    ridePctOverride={pct}
                  />
                );
              })
            ) : (
              filteredDestinations.slice(0, pageLimit).map((ranked, i) => {
                // Per-destination window: flex → this destination's own
                // best month; fixed → the global trip window. Used for
                // BOTH the routeKey lookup AND the card props — they
                // must match or the card silently mis-keys and the
                // injected price never resolves.
                const w = windowForDestination(ranked.destination.id);
                const k = origin
                  ? routeKey({
                      origin,
                      destination: representativeAirport(ranked.destination),
                      depart: w.depart,
                      returnDate: w.returnDate,
                      maxStops,
                    })
                  : null;
                const injected = k && liftedPrices.has(k)
                  ? liftedPrices.get(k) ?? null
                  : undefined;
                return (
                  <DestinationCard
                    key={ranked.destination.id}
                    ranked={ranked}
                    tripDays={isFlexMode ? flexTripLen : tripDays}
                    rank={i + 1}
                    sortMode={sortMode}
                    origin={origin}
                    depart={w.depart}
                    returnDate={w.returnDate}
                    maxStops={maxStops}
                    injectedPrice={injected}
                    inBatch={!!origin}
                    ridePctOverride={ridePctOf(ranked.best)}
                  />
                );
              })
            )}
          </div>

          {/* Load more — in single-spot flex it walks more date windows;
              in regular mode it walks more destinations. Both branches
              read from the SAME visible-vs-total relationship so the
              button never shows "10 of 10" before disappearing. */}
          {(() => {
            // hasMore must count what's actually RENDERED (destinations in
            // regular mode, date windows in single-spot flex) — never the
            // pre-aggregation spot set, which stayed > visibleCount forever and
            // showed a Load More that revealed nothing ("10 of 414 spots").
            // total/unitLabel drive the "X of Y" caption below the button —
            // deliberately RENDERED-only (sortedDestinations/sortedSingleSpotOptions),
            // same as hasMore just below. NOT filteredSpots.length (the
            // pre-aggregation set): that count is always >= what's rendered,
            // so using it here would show a misleading "10 of 414 spots" —
            // the exact bug hasMore was already fixed to avoid.
            const total = isSingleSpotFlex
              ? sortedSingleSpotOptions.length
              : filteredDestinations.length;
            const unitLabel = isSingleSpotFlex ? "dates" : "spots";
            // Compare against pageLimit, not visibleCount: the page-1 wind
            // floor can clamp the render below visibleCount (pageLimit =
            // strongCount), and decent-band survivors past the clamp must
            // keep a Load More to be reachable at all.
            const hasMore = isSingleSpotFlex
              ? sortedSingleSpotOptions.length > visibleCount
              : filteredDestinations.length > pageLimit;
            if (!hasMore) return null;
            return (
              <div className="flex flex-col items-center gap-2 mt-8">
                <button
                  onClick={() => setVisibleCount((n) => n + PAGINATION_STRIDE)}
                  className="px-8 py-3 rounded-xl bg-primary/10 border-2 border-primary text-primary font-bold text-[11px] tracking-widest uppercase hover:bg-primary/20 transition-colors flex items-center gap-2"
                >
                  <span className="material-symbols-outlined text-base">expand_more</span>
                  Load more
                </button>
                <span className="text-[10px] uppercase tracking-widest text-outline">
                  {Math.min(isSingleSpotFlex ? visibleCount : pageLimit, total)} of {total} {unitLabel}
                </span>
              </div>
            );
          })()}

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
                  pushParams((p) => {
                    p.set("depart", ymdLocal(start));
                    p.set("return", ymdLocal(end));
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

          {!loading && activeSpots.length > 0 && filteredDestinations.length === 0 && (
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
                  : allowedMonthIdxs
                    ? "No kiteable months in your selected window — try adding months, picking \"Any\", or switching to Fixed dates."
                    : "Try widening your destination, lowering the minimum wind speed or kite time %, raising the budget, or clearing water / skill requirements."}
              </p>
            </div>
          )}
        </div>

        {activeBanner && <AdBannerStrip banner={activeBanner} />}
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
          ? "border-2 border-primary bg-primary text-on-primary shadow-sm"
          : "border border-outline-variant/30 bg-surface-container-highest/30 text-on-surface-variant hover:bg-surface-container-highest/60"
      }`}
    >
      {children}
    </button>
  );
}
