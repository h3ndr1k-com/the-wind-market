"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { KiteSpot, RankedSpot, WaterCondition, SkillLevel, HourlyWind, Region, UserLocation, FlightPrice } from "@/types";
import {
  rankSpotsForWindow,
  blendForecastWithClimatology,
  tripAirTempC,
  isColdTrip,
  COLD_TRIP_C,
  rankSpotsByClimatology,
  scoreWind,
  scoreProximity,
  calculateWindDealScore,
  kiteableHoursPct,
  findSpotsBestMonths,
  enumerateMonthOptionsForSpot,
  windScoreForWindow,
  isPlausibleKiteableHours,
  climatologyMeanKts,
  MIN_CLIMATOLOGY_HOURS_PER_DAY,
  KITEABLE_MIN_PCT,
  type SpotBestMonth,
} from "@/lib/scoring";
import {
  KITING_DAY_HOURS,
  climatologyRideablePct,
} from "@/lib/climatology-pct";
import {
  windowsByDestination,
  type DestCandidateWindow,
} from "@/lib/candidate-windows";
import {
  pickBestRoiWindow,
  pickWindiestWindow,
  resolveDealWindow,
} from "@/lib/deal-window-resolver";
import { getOriginRef, originRefFromCoords } from "@/lib/origin-coords";
import { isRecommendableSpot } from "@/lib/paused-countries";
import { regionForCountry } from "@/lib/regions";
import { useSportMode } from "@/components/providers/sport-mode-provider";
import { useWindData } from "@/hooks/useWindData";
import { useGeolocation } from "@/hooks/useGeolocation";
import { useOriginAirport } from "@/hooks/useOriginAirport";
import { useDealsCurrency } from "@/hooks/useDealsCurrency";
import { CurrencyFilterSelect } from "@/components/search/currency-filter-select";
import type { SearchFilters } from "@/types";
import {
  useFlightPricesBatch,
  useFlightPricesRefresh,
  routeKey,
  type PriceRoute,
} from "@/hooks/useFlightPricesBatch";
import {
  compareDealMetrics,
  rankAdjustedFare,
  rankBestValueTwoStage,
  selectBestValueCandidates,
  type DealSortMetrics,
} from "@/lib/deal-sort";
import { orderVisibleDealRows } from "@/lib/deal-display-order";
import { estimateRouteFareUsd } from "@/lib/price-estimate";
import { fareForDealSorting } from "@/lib/destination-card-fare";
import { selectFixedDeals } from "@/lib/deal-cache-selection";
import {
  FORECAST_HORIZON_DAYS,
  LAST_FORECAST_DAY_OFFSET,
  shouldFetchLiveWind,
} from "@/lib/search-accuracy";
import { passesFlightResultFilters } from "@/lib/flight-result-filter";
import { dealRowPassesFlightFilters } from "@/lib/deal-row-filter";
import {
  INITIAL_COLD_PRICE_ROUTE_COUNT,
  COLD_WAVE_COOLDOWN_MS,
  shouldAdvanceColdWave,
  advanceColdCursor,
  requiredColdSearchCount,
} from "@/lib/cold-pricing";
import {
  initialDealsLoadProgress,
  shouldBlockInitialDeals,
  shouldShowWindExhausted,
  shouldShowWindPriceFallback,
  visiblePricesReady,
} from "@/lib/deals-loading";
import { DateOptimizer } from "@/components/deals/date-optimizer";
import { TopNav } from "@/components/layout/top-nav";
import { Footer } from "@/components/layout/footer";
import { DestinationCard } from "@/components/destinations/destination-card";
import { DealCardSkeleton } from "@/components/destinations/deal-card-skeleton";
import {
  aggregateSpotsByDestination,
  representativeAirport,
  destinationDedupeKey,
} from "@/lib/destinations";
import { pricingAirportsForDestination, pricingAirportsForSpot } from "@/lib/spot-airports";
import { cheapestDealPrice } from "@/lib/cheapest-deal-price";
import { CITY_AIRPORTS } from "@/lib/city-airports";
import { addMonths, format, startOfMonth } from "date-fns";
import {
  monthAbbrevToIdx,
  monthIdxToAbbrev,
  findNearestAirport,
  ymdLocal,
  haversineDistance,
} from "@/lib/utils";
import { AirportAutocomplete } from "@/components/ui/airport-autocomplete";
import { AdBannerStrip } from "@/components/ui/ad-banner";
import { activeBanner } from "@/lib/ads-config";
import { ProgressBar } from "@/components/ui/progress-bar";
import { useMinDuration } from "@/hooks/useMinDuration";
import { KiteSizeNudge } from "@/components/deals/kite-size-nudge";
import { WindExhaustedCard } from "@/components/deals/wind-exhausted-card";
import { useProfile } from "@/hooks/useProfile";
import { resolveRiderThreshold } from "@/lib/rider-threshold";
import { pageSearchParam, toURLSearchParams } from "@/lib/url-search-params";
import { rideableThresholdFor } from "@/lib/rideable-threshold";
import { FLEX_DATES_ENABLED } from "@/lib/feature-flags";
import {
  PriceRegistryProvider,
} from "@/contexts/price-registry";
import { countryRepeatsName, spotPlaceLabel } from "@/lib/spot-label";

type SortMode = "windValue" | "windOnly" | "bestPrice";

interface DealsClientProps {
  spots: KiteSpot[];
  pageSearchParams: Record<string, string | undefined>;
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
  // URL value stays bestPrice for existing bookmarks. Best Deals = cheapest
  // flights first (live/mock/estimate). Best Value mixes origin distance,
  // wind, and cheap fare.
  { value: "bestPrice", label: "Best Deals",           icon: "local_offer" },
];

// WIND_POOL_LIMIT is the live-forecast pool floor for every sort mode.
// Open-Meteo is free + cached. Origin proximity ranks this worldwide set; it
// does not choose which spots get a forecast. The pool expands past this
// floor whenever Load More pushes visibleCount beyond it, up to
// WIND_POOL_MAX, so users who keep scrolling keep getting live wind.
const WIND_POOL_LIMIT = 200;
const WIND_POOL_MAX = 400;
// Batch/cache-check a broad wind-ranked cohort so cached fares can backfill
// provider misses without allowing mediocre previously-cached destinations to
// define the page. The server schema caps one batch at 100 routes.
const PRICE_CANDIDATE_MULTIPLIER = 3;
const PRICE_BATCH_ROUTE_LIMIT = 100;
// Survives client navigation so returning from a card restores the exact same
// ten IDs even if a background refresh populated another candidate meanwhile.
const fixedDealSelections = new Map<string, string[]>();
// Trip-context reveal latch across soft nav (e.g. /deals → /flights → back)
// so remount does not flash skeletons over already-shown cards.
const revealedTripContexts = new Set<string>();
  // 10-then-Load More: reveal as soon as wind ranking has a page. Live fares
  // hydrate the visible cards in the background; labeled estimates fill blanks.
const PAGINATION_STRIDE = 10;
// Most extra destinations pulled in to replace cards hidden for having no
// bookable fare, per search.
const NO_FARE_BACKFILL_MAX = PAGINATION_STRIDE;

const DEALS_PAGE_STORAGE_PREFIX = "twm:deals-page:";
// v3: written when a card link is clicked (spot, destination, wind or
// /flights) and tagged with a token that is also stamped on the /deals
// history entry. Only a Back/Forward return to that same entry restores, so a
// fresh Find Deals visit never reopens mid-list (v1 saved on pagehide and did;
// v2 only covered /flights clicks, so returning from a spot page reset to #1).
const DEALS_SCROLL_STORAGE_PREFIX = "twm:deals-scroll:v3:";
const DEALS_SCROLL_HISTORY_KEY = "twmDealsScroll";
const DEALS_REVEALED_STORAGE_PREFIX = "twm:deals-revealed:";

function parsePageSizeParam(raw: string | null | undefined): number | null {
  if (raw == null || raw === "") return null;
  const n = Number(raw);
  if (!Number.isFinite(n) || n < PAGINATION_STRIDE) return null;
  return Math.min(WIND_POOL_MAX, Math.floor(n));
}

function readStoredPageSize(sig: string): number | null {
  try {
    return parsePageSizeParam(
      sessionStorage.getItem(`${DEALS_PAGE_STORAGE_PREFIX}${sig}`),
    );
  } catch {
    return null;
  }
}

function writeStoredPageSize(sig: string, n: number): void {
  try {
    sessionStorage.setItem(`${DEALS_PAGE_STORAGE_PREFIX}${sig}`, String(n));
  } catch {
    /* private mode / quota */
  }
}

type StoredScroll = {
  y: number;
  anchorRank: number | null;
  /** Identity of the clicked card (`data-deal-id`); survives re-sorting. */
  anchorId: string | null;
  token: string;
};

/** Token stamped on the current history entry by a card click, if any. */
function readHistoryScrollToken(): string | null {
  try {
    const state = window.history.state as Record<string, unknown> | null;
    const token = state?.[DEALS_SCROLL_HISTORY_KEY];
    return typeof token === "string" && token ? token : null;
  } catch {
    return null;
  }
}

/** Stamp the current /deals history entry so Back can prove it came from it. */
function stampHistoryScrollToken(token: string): void {
  try {
    window.history.replaceState(
      { ...(window.history.state ?? {}), [DEALS_SCROLL_HISTORY_KEY]: token },
      "",
    );
  } catch {
    /* history unavailable */
  }
}

function readStoredScroll(sig: string): StoredScroll | null {
  try {
    const raw = sessionStorage.getItem(`${DEALS_SCROLL_STORAGE_PREFIX}${sig}`);
    if (raw == null) return null;
    const parsed = JSON.parse(raw) as Partial<StoredScroll> | null;
    if (!parsed || typeof parsed !== "object") return null;
    if (typeof parsed.y !== "number" || !Number.isFinite(parsed.y) || parsed.y < 0) {
      return null;
    }
    if (typeof parsed.token !== "string" || !parsed.token) return null;
    return {
      y: parsed.y,
      anchorRank:
        typeof parsed.anchorRank === "number" &&
        Number.isInteger(parsed.anchorRank) &&
        parsed.anchorRank > 0
          ? parsed.anchorRank
          : null,
      anchorId:
        typeof parsed.anchorId === "string" && parsed.anchorId
          ? parsed.anchorId
          : null,
      token: parsed.token,
    };
  } catch {
    return null;
  }
}

function writeStoredScroll(
  sig: string,
  y: number,
  anchorRank: number | null,
  anchorId: string | null,
  token: string,
): void {
  try {
    const payload: StoredScroll = {
      y: Math.max(0, Math.round(y)),
      anchorRank,
      anchorId,
      token,
    };
    sessionStorage.setItem(
      `${DEALS_SCROLL_STORAGE_PREFIX}${sig}`,
      JSON.stringify(payload),
    );
  } catch {
    /* private mode / quota */
  }
}

function clearStoredScroll(sig: string): void {
  try {
    sessionStorage.removeItem(`${DEALS_SCROLL_STORAGE_PREFIX}${sig}`);
  } catch {
    /* private mode / quota */
  }
}

// "instant", not "auto": html has scroll-behavior: smooth, which turns "auto"
// into an animation that a later restore pass (or a slow device) cuts short.
function applyStoredScroll(saved: StoredScroll): void {
  // Prefer the card the reader clicked. On remount the list first paints in
  // pre-fare order and re-sorts as fares hydrate, so the same rank is briefly
  // a different card; restoring by rank left the reader on the wrong one.
  let anchor: Element | null = null;
  if (saved.anchorId != null) {
    for (const card of document.querySelectorAll("[data-deal-id]")) {
      if (card.getAttribute("data-deal-id") === saved.anchorId) {
        anchor = card;
        break;
      }
    }
  }
  if (!anchor && saved.anchorRank != null) {
    anchor = document.querySelector(`[data-deal-rank="${saved.anchorRank}"]`);
  }
  if (anchor instanceof HTMLElement) {
    anchor.scrollIntoView({ block: "center", behavior: "instant" });
    return;
  }
  window.scrollTo({ top: saved.y, left: 0, behavior: "instant" });
}

function wasTripRevealed(sig: string): boolean {
  if (revealedTripContexts.has(sig)) return true;
  try {
    return sessionStorage.getItem(`${DEALS_REVEALED_STORAGE_PREFIX}${sig}`) === "1";
  } catch {
    return false;
  }
}

function markTripRevealed(sig: string): void {
  revealedTripContexts.add(sig);
  try {
    sessionStorage.setItem(`${DEALS_REVEALED_STORAGE_PREFIX}${sig}`, "1");
  } catch {
    /* private mode / quota */
  }
}

/** Restore frozen ids for this page size or any prior page of the same cohort. */
function lookupCachedFixedIds(scopeSig: string, cohortSig: string): string[] {
  return (
    fixedDealSelections.get(scopeSig) ??
    fixedDealSelections.get(cohortSig) ??
    []
  );
}

/**
 * True when `frozenSig` is the current scope or an earlier/later page of the
 * same pricing cohort — used so Load more never unready the latch (which
 * emptied the list and jumped scroll to the top).
 */
function isSameCohortFixedSig(
  frozenSig: string,
  cohortSig: string,
  scopeSig: string,
): boolean {
  if (!frozenSig) return false;
  if (frozenSig === scopeSig || frozenSig.startsWith(`${scopeSig}|`)) return true;
  if (frozenSig === cohortSig || frozenSig.startsWith(`${cohortSig}|`)) return true;
  return false;
}

function sameIdList(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((id, i) => id === b[i]);
}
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
const MIN_CLIMATOLOGY_KTS = 12;   // kts (legacy fallback; mean at the 12 kt riding threshold)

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

function DealsClientInner({ spots, pageSearchParams }: DealsClientProps) {
  const searchParams = useMemo(
    () => ({
      get(key: string): string | null {
        return pageSearchParam(pageSearchParams, key);
      },
    }),
    [pageSearchParams],
  );
  const router = useRouter();
  const { location, requestLocation } = useGeolocation();
  const { sportMode } = useSportMode();
  const { origin: profileOrigin, setOrigin, clearOrigin } = useOriginAirport();
  const { profile, user } = useProfile();

  const seoRankedSpots = useMemo(
    () =>
      rankSpotsByClimatology(spots, new Date().getMonth() + 1, sportMode).slice(
        0,
        24,
      ),
    [spots, sportMode],
  );

  // Origin fallback: explicit profile/typed airport wins; otherwise derive the
  // nearest airport from browser geolocation so first-time visitors still get
  // flight prices (and the leaderboard ranks by ROI, not wind-only). Mirrors
  // HomeClient/TrendingSpots. Empty string = no origin known anywhere.
  const geoOrigin = useMemo(
    () => (location ? findNearestAirport(location.lat, location.lon).code : null),
    [location],
  );
  // Search URL wins: ?from= / ?origin= is the trip the user asked for (shared
  // /deals links, origin typed on this page). Stored profile/localStorage is
  // only the default when the URL has no airport. Previously profileOrigin
  // hid ?from=, so LHR vs JFK in the query kept the same stored origin and
  // the same destination carousel.
  const paramOrigin = useMemo(() => {
    const raw = (searchParams.get("from") || searchParams.get("origin") || "")
      .trim()
      .toUpperCase();
    if (!/^[A-Z]{3}$/.test(raw)) return null;
    return CITY_AIRPORTS.some((a) => a.iata.toUpperCase() === raw) ? raw : null;
  }, [searchParams]);
  const origin = paramOrigin || profileOrigin || geoOrigin || "";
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
  const userLocation = useMemo(
    (): UserLocation | null =>
      originRef ? { lat: originRef.lat, lon: originRef.lon } : location,
    [originRef, location],
  );
  const [sortMode, setSortMode] = useState<SortMode>("windValue");
  const cityParam = searchParams.get("city") || searchParams.get("from") || "";
  const departStr = searchParams.get("depart") || "";
  const returnStr = searchParams.get("return") || "";
  const tripLenParam = searchParams.get("trip_len") || "";

  // Date inputs keep a local draft and commit on blur/Enter. Pushing on every
  // onChange navigated the whole server page per keystroke — typing a year
  // fired several navigations, each re-sending all spots as RSC props.
  const [dateDraft, setDateDraft] = useState({ depart: departStr, ret: returnStr });
  const [dateDraftSource, setDateDraftSource] = useState({ depart: departStr, ret: returnStr });
  // Re-sync only when the URL dates actually change (a commit), not while typing.
  if (dateDraftSource.depart !== departStr || dateDraftSource.ret !== returnStr) {
    setDateDraftSource({ depart: departStr, ret: returnStr });
    setDateDraft({ depart: departStr, ret: returnStr });
  }

  // Filters from search window (see search-window.tsx handleSearch)
  const minWind = searchParams.get("min_wind")
    ? Number(searchParams.get("min_wind"))
    : null;
  // Rideable-hour threshold preference (8 / 10 / 12 kt). Separate from
  // min_wind (peak-wind hard filter). Default 12 = product standard.
  const RIDE_KTS_OPTIONS = [8, 10, 12] as const;
  const rideKtsRaw = Number(searchParams.get("ride_kts"));
  const rideKtsPref = (RIDE_KTS_OPTIONS as readonly number[]).includes(rideKtsRaw)
    ? rideKtsRaw
    : 12;
  // "Hide cold spots" filter (warm=1): drops trips whose typical daytime
  // temperature is below COLD_TRIP_C. Off by default — cold spots then rank
  // below warm ones instead (warm-first ordering).
  const warmOnly = searchParams.get("warm") === "1";
  const minRide = searchParams.get("min_ride")
    ? Number(searchParams.get("min_ride"))
    : null;
  const maxPriceUsd = searchParams.get("max_price")
    ? Number(searchParams.get("max_price"))
    : null;
  // Max Stops preference: 0=nonstop, 1, 2, or null=any. Set in the home
  // search Options. null when absent/blank.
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

  // Pagination + cold-pricing cursor, keyed to the search/filter context.
  // The counts are DERIVED against the current signature, so a context change
  // (new origin, dates, sort, sport, any filter) resets them in the SAME
  // render — an effect-based reset left one render computing liveCandidates /
  // wind requests / priceRoutes at the previous expanded count, which could
  // launch the very fan-out the reset exists to prevent. Never key the
  // signature to result counts (sortedDestinations.length): Load more grows
  // the pool, and treating that growth as a new search hid the cards the
  // user just requested.
  const paginationContextSig = [
    sortMode,
    sportMode,
    origin,
    departStr,
    returnStr,
    tripLenParam,
    searchParams.get("months") ?? "",
    minWind ?? "",
    minRide ?? "",
    maxPriceUsd ?? "",
    maxStops ?? "",
    maxDurationHrs ?? "",
    destType,
    destValue,
    waterConditions.join(","),
    skillLevels.join(","),
    warmOnly ? "warm" : "",
  ].join("|");
  // visibleCount: "Load more" reveals the next PAGINATION_STRIDE. Wind data
  // for the visible set is fetched eagerly; wind for climatology-ranked spots
  // up to WIND_POOL_LIMIT is fetched in the background so sort modes can
  // surface hidden champions.
  // coldPricedCount: how many candidate routes we've released to the live
  // Duffel fan-out. Grows a wave at a time until the page has enough confirmed
  // prices or its bounded backfill cohort is exhausted.
  //
  // Page size is restored from URL `n=` (preferred) or sessionStorage keyed by
  // paginationContextSig so Back from /flights keeps 20 cards, not a reset to 10.
  const urlPageSize = parsePageSizeParam(searchParams.get("n"));
  const restoredPageSize =
    urlPageSize ?? readStoredPageSize(paginationContextSig) ?? PAGINATION_STRIDE;
  const [pagination, setPagination] = useState<{
    sig: string;
    visible: number;
    cold: number;
  }>({
    sig: paginationContextSig,
    visible: restoredPageSize,
    cold: INITIAL_COLD_PRICE_ROUTE_COUNT,
  });
  const sigCurrent = pagination.sig === paginationContextSig;
  // Persist the reset immediately (setState-during-render, React's documented
  // "adjusting state when a prop changes" pattern — re-renders before any
  // effect runs). Without this, only the DERIVED values reset: the stored
  // counts kept the old signature, so navigating A → B → back to A
  // resurrected A's expanded pagination and fanned out at the stale count.
  // When the NEW context's URL already carries n=, honour it (shared links /
  // history restore); otherwise start at the stride.
  if (!sigCurrent) {
    const nextVisible =
      urlPageSize ?? readStoredPageSize(paginationContextSig) ?? PAGINATION_STRIDE;
    setPagination({
      sig: paginationContextSig,
      visible: nextVisible,
      cold: INITIAL_COLD_PRICE_ROUTE_COUNT,
    });
  }
  const visibleCount = sigCurrent ? pagination.visible : restoredPageSize;
  const coldPricedCount = sigCurrent
    ? pagination.cold
    : INITIAL_COLD_PRICE_ROUTE_COUNT;
  const updatePagination = useCallback(
    (patch: (cur: { visible: number; cold: number }) => { visible?: number; cold?: number }) =>
      setPagination((p) => {
        const fallbackVisible =
          parsePageSizeParam(searchParams.get("n")) ??
          readStoredPageSize(paginationContextSig) ??
          PAGINATION_STRIDE;
        const cur =
          p.sig === paginationContextSig
            ? p
            : {
                sig: paginationContextSig,
                visible: fallbackVisible,
                cold: INITIAL_COLD_PRICE_ROUTE_COUNT,
              };
        return { ...cur, ...patch(cur) };
      }),
    [paginationContextSig, searchParams],
  );
  const setVisibleCount = useCallback(
    (next: number | ((n: number) => number)) =>
      updatePagination((cur) => ({
        visible: typeof next === "function" ? next(cur.visible) : next,
      })),
    [updatePagination],
  );
  // Keep URL `n=` and sessionStorage in sync with visibleCount so remount /
  // Back restore the expanded page without a scroll jump from router.push.
  const persistVisibleCount = useCallback(
    (next: number) => {
      setVisibleCount(next);
      writeStoredPageSize(paginationContextSig, next);
      const params = toURLSearchParams(pageSearchParams);
      if (next <= PAGINATION_STRIDE) params.delete("n");
      else params.set("n", String(next));
      const qs = params.toString();
      router.replace(qs ? `/deals?${qs}` : "/deals", { scroll: false });
    },
    [setVisibleCount, paginationContextSig, pageSearchParams, router],
  );
  const setColdPricedCount = useCallback(
    (next: number | ((n: number) => number)) =>
      updatePagination((cur) => ({
        cold: typeof next === "function" ? next(cur.cold) : next,
      })),
    [updatePagination],
  );

  // Flex-mode month chip filter from the home-page search window. Empty/absent =
  // "Any" (full FLEX_HORIZON_MONTHS window). Set form lets the scoring helpers
  // skip disallowed months in their inner loop — preserves the "best month
  // AMONG allowed set" semantic instead of "best month overall, then dropped".
  const allowedMonthIdxs = useMemo(() => {
    // Flex on hold → ignore months= from old shared links.
    if (!FLEX_DATES_ENABLED) return undefined;
    const raw = searchParams.get("months") || "";
    if (!raw) return undefined;
    const idxs = raw
      .split(",")
      .map((s) => monthAbbrevToIdx(s.trim()))
      .filter((i) => i >= 0);
    return idxs.length > 0 ? new Set(idxs) : undefined;
  }, [searchParams]);

  const upcomingFlexMonths = useMemo(() => {
    const today = new Date();
    return Array.from({ length: 12 }, (_, i) => {
      const d = addMonths(startOfMonth(today), i);
      return {
        monthIdx: d.getMonth(),
        label: format(d, "MMM"),
        year: d.getFullYear(),
      };
    });
  }, []);

  // Weight-aware quiver floors (#137) for cards / session labels.
  const riderThreshold = useMemo(
    () => resolveRiderThreshold(sportMode, user ? profile : null),
    [sportMode, user, profile],
  );

  // Rideable threshold for daylight-hour % math:
  //   1. User preference ride_kts (8 / 10 / 12, default 12)
  //   2. Quiver / weight floor when gear implies a *lower* comfortable min
  //      (light-wind quiver still unlocks softer spots)
  // min_wind stays a peak-wind hard filter only — never the riding-time floor.
  const { threshold: gearRideableThreshold } = useMemo(
    () => rideableThresholdFor(sportMode, profile.gear),
    [sportMode, profile.gear],
  );
  const gearOrPersonalized = riderThreshold.personalized
    ? riderThreshold.lightWindMinKts
    : gearRideableThreshold;
  const rideableThreshold = Math.min(rideKtsPref, gearOrPersonalized);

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
    const params = toURLSearchParams(pageSearchParams);
    mutator(params);
    const qs = params.toString();
    router.push(qs ? `/deals?${qs}` : "/deals");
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

  const currencyParam = (searchParams.get("currency") || "").trim().toUpperCase();
  const [filterCurrency, setFilterCurrency] = useState<string | null>(null);
  useEffect(() => {
    try {
      const raw = localStorage.getItem("kite_search_filters");
      if (!raw) return;
      const parsed = JSON.parse(raw) as Partial<SearchFilters>;
      if (parsed.displayCurrency) {
        setFilterCurrency(parsed.displayCurrency.toUpperCase());
      }
    } catch {
      /* ignore */
    }
  }, []);
  const currencyOverride =
    /^[A-Z]{3}$/.test(currencyParam) ? currencyParam : filterCurrency;
  const { currency, signalLabel, isAuto } = useDealsCurrency(origin, currencyOverride);

  function setDisplayCurrency(code: string | null) {
    const normalized = code?.toUpperCase() ?? null;
    setFilterCurrency(normalized);
    try {
      const raw = localStorage.getItem("kite_search_filters");
      const parsed = raw ? (JSON.parse(raw) as Partial<SearchFilters>) : {};
      localStorage.setItem(
        "kite_search_filters",
        JSON.stringify({ ...parsed, displayCurrency: normalized }),
      );
    } catch {
      /* ignore */
    }
    pushParams((p) => {
      if (normalized) p.set("currency", normalized);
      else p.delete("currency");
    });
  }

  // Count active filters for the UI indicator — excludes the default "world" scope
  // and origin (which is a free-text input, not a filter).
  const activeFilterCount =
    (minWind != null ? 1 : 0) +
    (rideKtsPref !== 12 ? 1 : 0) +
    (minRide != null ? 1 : 0) +
    (maxPriceUsd != null ? 1 : 0) +
    (maxStops != null ? 1 : 0) +
    (maxDurationHrs != null ? 1 : 0) +
    (waterConditions.length > 0 ? 1 : 0) +
    (skillLevels.length > 0 ? 1 : 0) +
    (destType !== "world" && destValue ? 1 : 0) +
    (allowedMonthIdxs != null ? 1 : 0) +
    (currencyOverride ? 1 : 0) +
    (warmOnly ? 1 : 0);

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

  // Apply the settled filter contract: minimum wind uses forecast peak;
  // selected water conditions and skill levels use inclusive OR semantics.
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
    // Trip straddling the forecast horizon: forecast days + typical days.
    // Peak wind only exists for forecast days, so the hard min-wind filter
    // applies only when those days are most of the trip — one calm forecast
    // day must not hide a spot that is typically windy for the other six.
    const typicalDays = ranked.typicalDays ?? 0;
    const forecastDays = (ranked.totalDays ?? 0) - typicalDays;
    if (minWind != null && ranked.forecast.length > 0 && forecastDays >= typicalDays) {
      if (ranked.peakWindSpeedKts < minWind) return false;
    }
    // Riding % over the whole trip: blended for straddling trips.
    const tripRidePct = () =>
      typicalDays > 0
        ? (ranked.kiteableDaysPct ?? 0)
        : kiteableHoursPct(ranked.forecast, rideableThreshold, ranked.spot.id);

    // Kite time %: what fraction of daytime trip hours meet the wind threshold.
    // Threshold = user's min wind (if set) else 12 kts default.
    // Skip when we have no forecast data for this spot (avoids killing all spots
    // when the target date is beyond the 16-day horizon).
    if (minRide != null && ranked.forecast.length > 0) {
      if (tripRidePct() < minRide) return false;
    }

    // Default rideable floor when live forecast covers the trip: sub-30% spots
    // are not headline results (matches spot-detail KITEABLE_MIN_PCT). Skipped
    // when the user set min_ride explicitly (they control the bar) or when
    // forecast is empty (climatology / not-yet-loaded).
    if (minRide == null && ranked.forecast.length > 0) {
      if (tripRidePct() < KITEABLE_MIN_PCT) return false;
    }

    if (warmOnly && isColdTrip(ranked)) return false;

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

  // Commit the date draft in ONE navigation. Returns early when nothing changed.
  const commitDates = useCallback(
    (next: { depart: string; ret: string }) => {
      if (!next.depart && !FLEX_DATES_ENABLED) {
        // Dates are required while flex is on hold — restore the URL value.
        setDateDraft({ depart: departStr, ret: returnStr });
        return;
      }
      let ret = next.ret;
      if (next.depart && !FLEX_DATES_ENABLED && (!ret || next.depart >= ret)) {
        const r = new Date(`${next.depart}T00:00:00`);
        r.setDate(r.getDate() + Math.max(1, tripDays));
        ret = ymdLocal(r);
      }
      setDateDraft({ depart: next.depart, ret });
      if (next.depart === departStr && ret === returnStr) return;
      pushParams((p) => {
        if (!next.depart) {
          p.delete("depart");
          p.delete("return");
          return;
        }
        p.set("depart", next.depart);
        if (ret) p.set("return", ret);
        else p.delete("return");
      });
    },
    // pushParams closes over router + pageSearchParams, stable enough per render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [departStr, returnStr, tripDays],
  );

  // Native date inputs on mobile/Chrome commit on blur or Enter, but picking
  // from the calendar popup can leave focus in the field. Debounce a commit
  // so the page navigates shortly after the user picks or finishes typing.
  const dateCommitTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => {
    if (dateCommitTimeoutRef.current) clearTimeout(dateCommitTimeoutRef.current);
  }, []);
  const debouncedCommitDates = useCallback(
    (next: { depart: string; ret: string }) => {
      if (dateCommitTimeoutRef.current) clearTimeout(dateCommitTimeoutRef.current);
      dateCommitTimeoutRef.current = setTimeout(() => commitDates(next), 600);
    },
    [commitDates],
  );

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
      const end = new Date(returnDate);
      end.setDate(end.getDate() - 1);
      return { start: departDate, end };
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
  const beyondHorizonInfo = useMemo(() => {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const horizonEnd = new Date(today);
    // Last day the live forecast covers (today+13). A trip starting after it
    // has no forecast days at all.
    horizonEnd.setDate(horizonEnd.getDate() + LAST_FORECAST_DAY_OFFSET);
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
      if (!isRecommendableSpot(spot)) return false;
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
  // Flex on hold (src/lib/feature-flags.ts): page.tsx only mounts this
  // component with both dates when the flag is off, so this stays false.
  const isFlexMode = FLEX_DATES_ENABLED && !departStr && !returnStr;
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
      // An explicitly chosen month means "show me the best valid wind in this
      // month", even when a spot's broad curated peak-season tags omit it.
      // Plausibility + hours thresholds still apply. Default "Any month"
      // continues to respect curated bestMonths.
      !isMonthFlex,
    );
  }, [
    isFlexMode,
    filteredSpots,
    flexTripLen,
    allowedMonthIdxs,
    FLEX_HORIZON_MONTHS,
    isMonthFlex,
  ]);

  // Per-destination CANDIDATE trip windows for the cluster's top spot: ≤3
  // weekly (Saturday) windows spread across the destination's peak month, via
  // the shared windowsByDestination derivation (lib/candidate-windows.ts).
  // SAME function the warm-prices cron uses (see warm-windows.ts) so
  // priced-set === warm-set → every card is a warm-cache hit on load, not a
  // live Duffel fan-out. Weekly step gives real price spread (3 consecutive
  // days barely differ) and aligns with the cron's Saturday anchor. No global
  // month filter ("any") → this destination's recommended peak month only.
  const saturdayWindowsByDestination = useMemo(() => {
    if (!flexSpotMonths) return new Map<string, DestCandidateWindow[]>();
    return windowsByDestination(flexSpotMonths, flexTripLen, allowedMonthIdxs);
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
    // Every sort mode forecasts the worldwide climatology prefix. Origin
    // proximity ranks that pool afterwards; it does not decide who is fetched.
    const poolSize = Math.min(WIND_POOL_MAX, Math.max(visibleCount, WIND_POOL_LIMIT));

    if (flexSpotMonths) {
      return flexSpotMonths.map((e) => e.spot).slice(0, poolSize);
    }

    const month = tripWindow.start.getMonth() + 1;
    const monthIdx = month - 1;
    const climatologyEligible = filtered.filter((s) => {
      const hours = s.kiteableHoursByMonth?.[monthIdx];
      if (typeof hours === "number") return hours >= MIN_CLIMATOLOGY_HOURS;
      const kts = s.meanWindKtsByMonth?.[monthIdx];
      return typeof kts === "number" && kts >= MIN_CLIMATOLOGY_KTS;
    });
    const eligibleIds = new Set(climatologyEligible.map((s) => s.id));
    const offSeason = filtered.filter((s) => !eligibleIds.has(s.id));

    const climatologyRanked = rankSpotsByClimatology(climatologyEligible, month, sportMode);
    return [...climatologyRanked, ...offSeason].slice(0, poolSize);
  }, [
    filteredSpots,
    flexSpotMonths,
    tripWindow,
    sportMode,
    visibleCount,
  ]);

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
  }, [flexSpotMonths, candidateWindowsByDestination, flexTripLen]);

  // Fixed-date worldwide ranking must compare the complete forecast pool
  // before selecting ten destinations. The old visible-10 + idle-prefetch-50
  // split froze/priced the first partial ranking, so better spots discovered by
  // the prefetch could never enter the page. useWindData bounds each request to
  // 50 spots and fetches the comparison pool in parallel chunks.
  const visibleIds = useMemo(
    () => {
      if (isFlexMode) return candidateIds.filter((id) => inHorizonSpotIds.has(id));
      if (
        !shouldFetchLiveWind({
          isFlexMode: false,
          daysUntilDepart: beyondHorizonInfo.daysOut,
          tripFitsInForecastHorizon: !beyondHorizonInfo.beyond,
        })
      ) {
        return [];
      }
      // candidateIds is already capped at liveCandidates' poolSize (which
      // tracks visibleCount up to WIND_POOL_MAX). No second cap here — a stale
      // 200 slice stranded users whose Load More demand had grown the pool,
      // leaving later cards without live wind and reading as "no more wind".
      return candidateIds;
    },
    [isFlexMode, candidateIds, inHorizonSpotIds, beyondHorizonInfo],
  );
  const { forecasts: visibleForecasts, loading, error } = useWindData(visibleIds);
  const forecasts: Map<string, HourlyWind[]> | null = visibleForecasts;

  const { rankedSpots, forecastUnavailable } = useMemo(() => {
    if (!forecasts) return { rankedSpots: [] as RankedSpot[], forecastUnavailable: false };

    const liveRanked = rankSpotsForWindow(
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
    const anySpotHasData = liveRanked.some((r) => (r.totalDays ?? 0) > 0);
    // Trip days past the forecast (today+13) are filled with typical wind so
    // a trip that straddles the horizon is ranked on the whole trip.
    const ranked = isFlexMode
      ? liveRanked
      : blendForecastWithClimatology(liveRanked, windWindow.start, windWindow.end, originRef ?? location);

    // Hide spots with no usable forecast data (fetch failed or beyond 16-day horizon).
    // We no longer strictly filter out sub-floor spots, so the user can always
    // click 'Load more' to see the remaining spots even if their wind isn't great.
    const filtered = ranked.filter((r) => (r.totalDays ?? 0) > 0);
    return { rankedSpots: filtered, forecastUnavailable: !anySpotHasData };
  }, [liveCandidates, forecasts, windWindow, originRef, location, rideableThreshold, isFlexMode]);

  // Live wind failed for an in-horizon fixed trip (Open-Meteo down or
  // rate-limited): rank on typical wind instead of an error screen.
  const liveWindFailed =
    !isFlexMode &&
    !beyondHorizonInfo.beyond &&
    !loading &&
    (!!error || forecastUnavailable);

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
      const best = pickWindiestWindow(cands, (c) =>
        windScoreForWindow(full, c.depart, flexTripLen, e.spot.id, rideableThreshold, sportMode),
      );
      if (best) m.set(destId, { depart: best.depart, returnDate: best.returnDate });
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
  // (8-year historical hours/day with wind ≥ 12 kt, 0-24 scale).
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
    const DAYLIGHT_KITE_HOURS = KITING_DAY_HOURS;

    // Flex branch: synthesize from each spot's OWN best month. Best Value
    // stays inside the worldwide forecast prefix (liveCandidates). Other
    // modes keep the full climatology list. windScore uses that month's
    // hours/day — not the trip-window month — so a Dec 9h/day peak outranks
    // a Jul 6h/day peak.
    const flexEntries = flexSpotMonths;
    if (flexEntries) {
      const allow =
        sortMode === "windValue" && userLocation
          ? new Set(liveCandidates.map((s) => s.id))
          : null;
      const flexForPool = allow
        ? flexEntries.filter((e) => allow.has(e.spot.id))
        : flexEntries;
      return flexForPool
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
          const meanKts = climatologyMeanKts(e.spot, e.monthIdx);
          return {
            spot: e.spot,
            windScore: cappedHours,
            proximityScore: 0,
            compositeScore: cappedHours,
            avgWindSpeedKts: meanKts ?? 0,
            peakWindSpeedKts: meanKts != null ? meanKts * 1.35 : 0,
            dominantDirection: 0,
            forecast: [] as HourlyWind[],
            totalDays: 0,
            kiteableDays: 0,
            kiteableDaysPct: climatologyRideablePct(e.hoursPerDay),
          };
        });
    }

    if (!beyondHorizonInfo.beyond && !liveWindFailed) return [];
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
        const meanKts = climatologyMeanKts(spot, idx);
        return {
          spot,
          windScore: hoursPerDay,
          proximityScore: 0,
          compositeScore: hoursPerDay,
          avgWindSpeedKts: meanKts ?? 0,
          peakWindSpeedKts: meanKts != null ? meanKts * 1.35 : 0,
          dominantDirection: 0,
          forecast: [] as HourlyWind[],
          totalDays: 0,
          kiteableDays: 0,
          kiteableDaysPct: climatologyRideablePct(raw),
          tripAirTempC: tripAirTempC(spot, [], windWindow.start, windWindow.end),
        };
      })
      // Same in-season bar the candidate pool uses: off-season spots padded
      // into the pool (e.g. El Médano at 1.8 h/day in January) must not
      // surface as 0-star results.
      .filter((r) => r.windScore >= MIN_CLIMATOLOGY_HOURS);
  }, [
    flexSpotMonths,
    sortMode,
    userLocation,
    beyondHorizonInfo.beyond,
    liveWindFailed,
    liveCandidates,
    tripWindow,
    windWindow,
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
    isFlexMode ||
    ((beyondHorizonInfo.beyond || liveWindFailed) && climatologySpots.length > 0);
  const activeSpots = usingClimatology ? climatologySpots : rankedSpots;

  // Lift flight prices up to the parent so we can sort Best Price by them.
  // Cards' useFlightPrice call short-circuits when an injected price is passed.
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
  const {
    prices: liftedPrices,
    loading: pricesLoading,
    settled: pricesSettled,
    noFlight: batchNoFlight,
  } = useFlightPricesBatch(priceRoutes, maxStops, 0, currency);

  const fareScope = `${paginationContextSig}|${currency}|${maxStops ?? ""}`;
  const [refreshSnapshot, setRefreshSnapshot] = useState<{
    scope: string;
    prices: Map<string, FlightPrice>;
    noFlight: ReadonlySet<string>;
    unreliable: ReadonlySet<string>;
  }>({ scope: fareScope, prices: new Map(), noFlight: new Set(), unreliable: new Set() });
  const cardPrices = useMemo(() => {
    const merged = new Map(liftedPrices);
    if (refreshSnapshot.scope === fareScope) {
      for (const [key, price] of refreshSnapshot.prices) merged.set(key, price);
      // A re-quote that found no fare, or only an outlier, withdraws the
      // cached discovery fare so the card cannot disagree with Check flight.
      for (const key of refreshSnapshot.noFlight) merged.set(key, null);
      for (const key of refreshSnapshot.unreliable) merged.set(key, null);
    }
    return merged;
  }, [liftedPrices, refreshSnapshot, fareScope]);

  // Routes a provider CONFIRMED have no bookable fare (server noFlight verdicts
  // plus live no-fare / unreliable answers). A bare null in cardPrices is also
  // what a cache miss looks like, so the price/duration filters must not read
  // it as "no fare" (see dealRowPassesFlightFilters).
  const confirmedNoFareKeys = useMemo(() => {
    const keys = new Set<string>(batchNoFlight);
    if (refreshSnapshot.scope === fareScope) {
      for (const key of refreshSnapshot.noFlight) keys.add(key);
      for (const key of refreshSnapshot.unreliable) keys.add(key);
    }
    return keys;
  }, [batchNoFlight, refreshSnapshot, fareScope]);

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
      // Origin-aware Best Value (and wind-ranked other modes): two pages'
      // worth covers everything before a Load More re-fires this effect.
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
      if (!cancelled) {
        setTpMonthReady(true);
      }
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
    for (const [destId, candidates] of candidateWindowsByDestination) {
      const airport = airportByDestination.get(destId);
      if (!airport) continue;
      const spot = spotByDestination.get(destId);
      const forecast = (spot && forecasts?.get(spot.id)) || [];
      const best = pickBestRoiWindow(
        candidates,
        (w) => {
          const fp = cardPrices.get(
            routeKey({
              origin,
              destination: airport,
              depart: w.depart,
              returnDate: w.returnDate,
              maxStops,
            }),
          );
          return fp ? parseFloat(fp.amount) : null;
        },
        (c) =>
          spot
            ? windScoreForWindow(forecast, c.depart, flexTripLen, spot.id, rideableThreshold, sportMode)
            : null,
      );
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
    cardPrices,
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
    (destId: string): { depart: string; returnDate: string } =>
      resolveDealWindow(destId, {
        best: bestWindowByDestination,
        starred: flexStarWindowByDest,
        candidates: candidateWindowsByDestination,
        fallback: { depart: effectiveDepart, returnDate: effectiveReturn },
      }),
    [bestWindowByDestination, flexStarWindowByDest, candidateWindowsByDestination, effectiveDepart, effectiveReturn],
  );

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
    // Fixed trip straddling the forecast horizon: kiteableDaysPct is the
    // day-weighted blend of the live forecast days and typical wind for the
    // rest (blendForecastWithClimatology).
    if ((s.typicalDays ?? 0) > 0) return s.kiteableDaysPct ?? 0;
    // Live forecast present. In flex mode we only attach a live forecast to
    // spots whose trip falls inside the 14-day horizon (see climatologySpots),
    // so the forecast covers the actual travel window — trust it fully, same as
    // fixed-date mode. (Previously blended 60% climatology + 40% live in flex,
    // which let a dead-calm 2-week forecast keep a high historical rating and
    // rank #1 — the reported "63% history but 2 kt forecast" bug.)
    return kiteableHoursPct(s.forecast, rideableThreshold, s.spot.id);
  }, [rideableThreshold]);

  // Spot order picks the cluster winner before destination aggregation.
  // Best Value uses a stable distance estimate (not streaming fares) plus
  // live ride % and origin proximity — the same two-tier comparator as the
  // card list. Streaming prices stay at destination rank so cards don't
  // reshuffle while quotes arrive.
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
      if (sortMode === "windValue") {
        const metricsFor = (s: RankedSpot): DealSortMetrics => {
          const airport = s.spot.nearestAirport;
          const price =
            origin && airport
              ? estimateRouteFareUsd(origin, airport, { oneWay: !returnStr })
              : null;
          const ridePct = ridePctOf(s);
          // Estimates have no stop count yet — no penalty. Live quotes apply
          // rankAdjustedFare in the destination ranking path below.
          const windValueSort = calculateWindDealScore({
            ridePct,
            flightCost: price,
            discountPct: 0,
          }).displayStars;
          return {
            id: s.spot.id,
            name: s.spot.name,
            ridePct,
            windValueSort,
            discountPct: 0,
            price,
            stops: null,
            proximityScore: userLocation
              ? scoreProximity(s.spot, userLocation)
              : undefined,
          };
        };
        return compareDealMetrics("windValue", metricsFor(a), metricsFor(b));
      }
      const aPct = ridePctOf(a);
      const bPct = ridePctOf(b);
      if (aPct !== bPct) return bPct - aPct;
      if (Math.abs(b.peakWindSpeedKts - a.peakWindSpeedKts) > 0.5) {
        return b.peakWindSpeedKts - a.peakWindSpeedKts;
      }
      if (b.avgWindSpeedKts !== a.avgWindSpeedKts) {
        return b.avgWindSpeedKts - a.avgWindSpeedKts;
      }
      if (userLocation) {
        const aProx = scoreProximity(a.spot, userLocation);
        const bProx = scoreProximity(b.spot, userLocation);
        if (aProx !== bProx) return bProx - aProx;
      }
      return a.spot.name.localeCompare(b.spot.name);
    });
    // matchesFilters closes over searchParams-derived values (destType,
    // destValue, etc.); listing them all would bloat the deps list. The
    // searchParams ref is stable per navigation so referencing it is enough
    // to re-sort when filters change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeSpots, sortMode, ridePctOf, origin, returnStr, userLocation]);

  // Single-spot flex: sort the per-window options by current sortMode.
  // Each option's price is looked up via cardPrices using routeKey
  // (which includes depart) — so N options of the same destination
  // still resolve to N distinct prices. The PriceRegistry collapses to
  // one entry per destinationId in this mode (multiple cards register
  // under the same id and the last writer wins), but we don't read it
  // here — cardPrices is the canonical source for the bestPrice sort.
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
    const estimateUsd = origin
      ? estimateRouteFareUsd(origin, singleSpotForFlex.nearestAirport, {
          oneWay: false,
        })
      : null;
    const infoFor = (
      opt: SpotBestMonth,
    ): { amount: number | null; discountPct: number; stops: number | null } => {
      if (!origin) return { amount: estimateUsd, discountPct: 0, stops: null };
      const hit = cheapestDealPrice({
        origin,
        primaryAirport: singleSpotForFlex.nearestAirport,
        spots: [singleSpotForFlex],
        depart: opt.departISO,
        returnDate: opt.returnISO,
        maxStops,
        cardPrices,
      });
      if (!hit.price) return { amount: estimateUsd, discountPct: 0, stops: null };
      const fare = fareForDealSorting(hit.price, estimateUsd);
      return {
        amount: fare.flightCost,
        discountPct: hit.price.discountPct ?? 0,
        stops: fare.stops,
      };
    };
    const metricsFor = (o: SpotBestMonth): DealSortMetrics => {
      const info = infoFor(o);
      const ridePct = climatologyRideablePct(o.hoursPerDay);
      const windValueSort = calculateWindDealScore({
        ridePct,
        flightCost: rankAdjustedFare(info.amount, info.stops) ?? info.amount,
        discountPct: info.discountPct,
      }).displayStars;
      return {
        id: `${singleSpotForFlex.id}:${o.departISO}`,
        name: singleSpotForFlex.name,
        ridePct,
        windValueSort,
        discountPct: info.discountPct,
        price: info.amount,
        stops: info.stops,
        proximityScore: userLocation
          ? scoreProximity(singleSpotForFlex, userLocation)
          : undefined,
      };
    };
    const opts = [...singleSpotFlexOptions];
    switch (sortMode) {
      case "windOnly":
        return opts.sort((a, b) => b.hoursPerDay - a.hoursPerDay);
      case "bestPrice":
        return opts.sort((a, b) => {
          const pa = infoFor(a).amount ?? Number.POSITIVE_INFINITY;
          const pb = infoFor(b).amount ?? Number.POSITIVE_INFINITY;
          if (pa !== pb) return pa - pb;
          return b.hoursPerDay - a.hoursPerDay;
        });
      case "windValue":
      default:
        return opts.sort((a, b) =>
          compareDealMetrics("windValue", metricsFor(a), metricsFor(b)),
        );
    }
  }, [
    isSingleSpotFlex,
    singleSpotForFlex,
    singleSpotFlexOptions,
    sortMode,
    cardPrices,
    origin,
    maxStops,
    userLocation,
  ]);
  const confirmedSingleSpotOptions = useMemo(() => {
    if (!origin || !singleSpotForFlex) return sortedSingleSpotOptions;
    return sortedSingleSpotOptions.filter((option) => {
      const key = routeKey({
        origin,
        destination: singleSpotForFlex.nearestAirport,
        depart: option.departISO,
        returnDate: option.returnISO,
        maxStops,
      });
      return cardPrices.get(key) != null;
    });
  }, [
    origin,
    singleSpotForFlex,
    sortedSingleSpotOptions,
    maxStops,
    cardPrices,
  ]);

  // Origin-nearby (Best Value) or wind-led, hub-deduped destination base.
  // Freeze seeds from rankedDestinations after stage-2 fare rank.
  const dedupedDestinations = useMemo(() => {
    const aggregated = aggregateSpotsByDestination(sortedSpots);
    // Dedupe destinations that resolve to the SAME commercial hub — they'd
    // otherwise render as two cards showing the identical flight/price (e.g.
    // Bonaire's spots route via AUA, so Bonaire + Aruba are literally the same
    // YUL→AUA flight). Keep the higher-ranked (wind-first) one.
    const seenHub = new Set<string>();
    const seenDisplay = new Set<string>();
    const seenGeo: Array<{ lat: number; lon: number; country: string }> = [];
    const GEO_DEDUPE_KM = 5;
    return aggregated.filter((d) => {
      const hub = representativeAirport(d.destination);
      if (seenHub.has(hub)) return false;
      // Second tier: alias-normalized title + country (Cap-aux-Meules vs
      // Îles-de-la-Madeleine share one dedupe key).
      const displayKey = destinationDedupeKey(d.destination);
      if (seenDisplay.has(displayKey)) return false;
      const c = d.destination.centroid;
      for (const g of seenGeo) {
        if (g.country !== d.destination.country) continue;
        if (
          haversineDistance(c.lat, c.lon, g.lat, g.lon) <= GEO_DEDUPE_KM
        ) {
          return false;
        }
      }
      seenHub.add(hub);
      seenDisplay.add(displayKey);
      seenGeo.push({
        lat: c.lat,
        lon: c.lon,
        country: d.destination.country,
      });
      return true;
    });
  }, [sortedSpots]);

  const destinationDealMetrics = useCallback(
    (
      r: (typeof dedupedDestinations)[number],
      prices: Map<string, FlightPrice | null> | null,
    ): DealSortMetrics => {
      const ridePct = ridePctOf(r.best);
      const destAirport = representativeAirport(r.destination);
      const w = windowForDestination(r.destination.id);
      let quote: FlightPrice | null | undefined;
      if (prices && origin) {
        const hit = cheapestDealPrice({
          origin,
          primaryAirport: destAirport,
          spots: r.destination.spots,
          depart: w.depart,
          returnDate: w.returnDate,
          maxStops,
          cardPrices: prices,
        });
        quote = hit.price ?? undefined;
      }
      const estimate = origin
        ? estimateRouteFareUsd(origin, destAirport, {
            oneWay: !w.returnDate,
          })
        : null;
      const fare = fareForDealSorting(quote, estimate);
      const score = calculateWindDealScore({
        ridePct,
        flightCost:
          rankAdjustedFare(fare.flightCost, fare.stops) ?? fare.flightCost,
        discountPct:
          quote && typeof quote === "object" ? (quote.discountPct ?? 0) : 0,
      });
      return {
        id: r.destination.id,
        name: r.best.spot.name,
        ridePct,
        windValueSort: score.displayStars,
        discountPct:
          quote && typeof quote === "object" ? (quote.discountPct ?? 0) : 0,
        price: fare.flightCost,
        stops: fare.stops,
        proximityScore: userLocation
          ? scoreProximity(r.best.spot, userLocation)
          : undefined,
      };
    },
    [
      ridePctOf,
      origin,
      windowForDestination,
      maxStops,
      userLocation,
    ],
  );

  // Rank with one score function. List order and card Wind Value both read
  // destinationDealMetrics so displayed stars stay monotonic as fares stream in.
  const rankDestinationsByDealScore = useCallback(
    (prices: Map<string, FlightPrice | null> | null) => {
      const metrics = new Map<string, number>();
      const metricFor = (
        r: (typeof dedupedDestinations)[number],
      ): DealSortMetrics => {
        const m = destinationDealMetrics(r, prices);
        metrics.set(r.destination.id, m.windValueSort);
        return m;
      };
      const rankGroup = (group: typeof dedupedDestinations) => {
        const candidates =
          sortMode === "windValue" && userLocation
            ? selectBestValueCandidates(
                group,
                (ranked) => ({
                  ridePct: ridePctOf(ranked.best),
                  proximityScore: scoreProximity(ranked.best.spot, userLocation),
                }),
                visibleCount * PRICE_CANDIDATE_MULTIPLIER,
              )
            : group;
        return sortMode === "windValue"
          ? rankBestValueTwoStage(candidates, metricFor)
          : [...group].sort((a, b) =>
              compareDealMetrics(sortMode, metricFor(a), metricFor(b)),
            );
      };
      // Wind first (owner decision 2026-12): one ranking for warm and cold
      // trips. A warm tier above every cold one put weak winter spots (the
      // Canaries at 2-4 h/day) above Sylt or Rømø at 7 h/day. Riders who
      // want warmth use the "Hide cold spots" filter (warm=1).
      const sorted = rankGroup(dedupedDestinations);
      return { sorted, windValueByDestId: metrics };
    },
    [
      dedupedDestinations,
      sortMode,
      destinationDealMetrics,
      userLocation,
      visibleCount,
      ridePctOf,
    ],
  );
  const estimateRanked = useMemo(
    () => rankDestinationsByDealScore(null),
    [rankDestinationsByDealScore],
  );
  const liveRanked = useMemo(
    () => rankDestinationsByDealScore(cardPrices),
    [rankDestinationsByDealScore, cardPrices],
  );
  // Working (live) rank seeds the pricing cohort; display order publishes later.
  const rankedDestinations = liveRanked.sorted;

  // Freeze the provider cohort independently from the price-aware display
  // order. Live wind can finish in several chunks and fares can later reorder
  // cards; neither event is permission to replace an in-flight destination
  // with a new cold lookup. The cohort resets for a materially new search and
  // only appends when Load More increases the visible page size.
  // Seed from rankedDestinations so Best Value (headline wind, then fare and
  // proximity) and Best Deals (cheapest first) pick the page.
  const pricingCohortSig = `${paginationContextSig}|${sortMode}`;
  const [pricingCohort, setPricingCohort] = useState<{
    sig: string;
    ids: string[];
    ready: boolean;
  }>({ sig: pricingCohortSig, ids: [], ready: false });
  useEffect(() => {
    if (loading || (isMonthFlex && !tpMonthReady)) return;
    setPricingCohort((current) => {
      const baseIds =
        current.sig === pricingCohortSig ? current.ids : [];
      const target = Math.min(
        visibleCount * PRICE_CANDIDATE_MULTIPLIER,
        PRICE_BATCH_ROUTE_LIMIT,
        rankedDestinations.length,
      );
      if (baseIds.length >= target) {
        if (current.sig === pricingCohortSig && current.ready) return current;
        if (
          current.sig === pricingCohortSig &&
          sameIdList(current.ids, baseIds)
        ) {
          return current.ready ? current : { ...current, ready: true };
        }
        return { sig: pricingCohortSig, ids: baseIds, ready: true };
      }
      const seen = new Set(baseIds);
      const ids = [...baseIds];
      for (const ranked of rankedDestinations) {
        const id = ranked.destination.id;
        if (!seen.has(id)) {
          seen.add(id);
          ids.push(id);
        }
        if (ids.length >= target) break;
      }
      if (
        current.sig === pricingCohortSig &&
        current.ready &&
        sameIdList(current.ids, ids)
      ) {
        return current;
      }
      return { sig: pricingCohortSig, ids, ready: true };
    });
  }, [loading, isMonthFlex, tpMonthReady, rankedDestinations, pricingCohortSig, visibleCount]);
  const pricingCohortReady =
    pricingCohort.sig === pricingCohortSig && pricingCohort.ready;
  const pricingDestinations = useMemo(() => {
    if (!pricingCohortReady) return [];
    const byId = new Map(
      dedupedDestinations.map((ranked) => [ranked.destination.id, ranked]),
    );
    return pricingCohort.ids
      .map((id) => byId.get(id))
      .filter((ranked): ranked is (typeof dedupedDestinations)[number] => !!ranked);
  }, [pricingCohort, pricingCohortReady, dedupedDestinations]);

  // Live fare refresh hydrates chips; list order follows rankedDestinations
  // (estimates first, then live quotes as they land).
  const sortedDestinations = rankedDestinations;

  // Flight-dependent filters live at the list level so ranks, counts, and
  // pagination describe exactly what is rendered. Price/duration caps only;
  // confirmed no-fare routes stay visible with a clear empty fare state.
  const filterDealRows = useCallback(
    (rows: typeof sortedDestinations) => {
      const applyPriceFilters = maxPriceUsd != null || maxDurationHrs != null;
      if (!applyPriceFilters) return rows;
      return rows.filter((ranked) => {
        if (!origin) return true;
        const w = windowForDestination(ranked.destination.id);
        return dealRowPassesFlightFilters({
          origin,
          primaryAirport: representativeAirport(ranked.destination),
          spots: ranked.destination.spots,
          depart: w.depart,
          returnDate: w.returnDate,
          maxStops,
          cardPrices,
          confirmedNoFareKeys,
          filters: { maxPriceUsd, maxDurationHrs },
        });
      });
    },
    [
      maxPriceUsd,
      maxDurationHrs,
      origin,
      windowForDestination,
      maxStops,
      cardPrices,
      confirmedNoFareKeys,
    ],
  );
  const filteredDestinations = useMemo(
    () => filterDealRows(sortedDestinations),
    [filterDealRows, sortedDestinations],
  );
  const filteredEstimateDestinations = useMemo(
    () => filterDealRows(estimateRanked.sorted),
    [filterDealRows, estimateRanked.sorted],
  );

  // Freeze the wind-ranked visible page once live wind (and month-flex trip
  // windows) have settled. windRankingSig fingerprints the top of the list so
  // climatology-first ordering cannot stick after Open-Meteo corrects ride %.
  //
  // SCOPE vs RANK SIG: selectionScopeSig is the material search identity
  // (cohort + page size). windRankingSig is only a *first-latch* hint — once
  // we freeze ids for a scope, price-aware re-sorts of filteredDestinations
  // (cardPrices / PriceRegistry mid-refresh) must NOT unready the latch or
  // re-pick ids. That unready gap emptied selectedPriceRoutes, aborted the
  // live refresh after 1–2 hits, cleared updates, and flickered cards 10↔0.
  const windRankingReady = !loading && (!isMonthFlex || tpMonthReady);
  const windRankingSig = useMemo(() => {
    if (!windRankingReady) return "pending";
    // Fingerprint ORDER only — ride % in the sig caused fixedSelection to
    // re-freeze on every Open-Meteo chunk (bounce/refresh loop on mobile).
    return filteredDestinations
      .slice(0, Math.max(visibleCount, 10))
      .map((r) => r.destination.id)
      .join("|");
  }, [windRankingReady, filteredDestinations, visibleCount]);

  const selectionScopeSig = `${pricingCohortSig}|${visibleCount}`;
  // Destinations whose live search found no bookable fare are hidden from the
  // list (see hiddenNoFareDestIds). Each one hidden extends the frozen
  // selection by one, so the page is backfilled with the next-ranked
  // destination instead of showing fewer cards.
  const noFareBackfillSig = `${pricingCohortSig}|${fareScope}`;
  const [noFareBackfill, setNoFareBackfill] = useState<{ sig: string; count: number }>({
    sig: "",
    count: 0,
  });
  const noFareBackfillCount =
    noFareBackfill.sig === noFareBackfillSig ? noFareBackfill.count : 0;
  const selectionTarget = visibleCount + noFareBackfillCount;
  const fixedSelectionSig = `${selectionScopeSig}|${windRankingSig}`;
  // Prefer module cache even before wind settles so Back-from-/flights remount
  // can paint the previous frozen ids immediately (no empty-list scroll jump).
  const cachedFixedIds = lookupCachedFixedIds(
    selectionScopeSig,
    pricingCohortSig,
  );
  const [fixedSelection, setFixedSelection] = useState<{
    sig: string;
    ids: string[];
    ready: boolean;
  }>({
    sig: cachedFixedIds.length > 0 ? selectionScopeSig : fixedSelectionSig,
    ids: cachedFixedIds,
    ready: cachedFixedIds.length > 0,
  });
  useEffect(() => {
    if (!pricingCohortReady || !windRankingReady) return;

    const cohortIds = new Set(pricingCohort.ids);
    const pool = filteredDestinations.filter((ranked) =>
      cohortIds.has(ranked.destination.id),
    );

    const cacheIds = (ids: string[]) => {
      // Scope (page size) + cohort (any page of this search) + rank sig (debug).
      fixedDealSelections.set(selectionScopeSig, ids);
      fixedDealSelections.set(pricingCohortSig, ids);
      fixedDealSelections.set(fixedSelectionSig, ids);
    };

    // Same cohort already frozen — APPEND-ONLY growth on Load more.
    // Never re-select or reorder the first N; never clear ready while the
    // next scope (visibleCount bump) computes.
    if (
      fixedSelection.ready &&
      fixedSelection.ids.length > 0 &&
      isSameCohortFixedSig(
        fixedSelection.sig,
        pricingCohortSig,
        selectionScopeSig,
      )
    ) {
      if (fixedSelection.ids.length >= selectionTarget) {
        if (fixedSelection.sig !== selectionScopeSig) {
          cacheIds(fixedSelection.ids);
          setFixedSelection({
            sig: selectionScopeSig,
            ids: fixedSelection.ids,
            ready: true,
          });
        }
        return;
      }
      const existing = new Set(fixedSelection.ids);
      const need = selectionTarget - fixedSelection.ids.length;
      const more = selectFixedDeals(
        pool.filter((ranked) => !existing.has(ranked.destination.id)),
        need,
      ).map((ranked) => ranked.destination.id);
      setFixedSelection((prev) => {
        const ids = [...prev.ids, ...more];
        const unchanged = sameIdList(prev.ids, ids);
        if (prev.ready && prev.sig === selectionScopeSig && unchanged) {
          return prev;
        }
        // Pool exhausted before visibleCount — latch ready without setState churn.
        if (unchanged) {
          if (prev.sig === selectionScopeSig && prev.ready) return prev;
          cacheIds(ids);
          return { sig: selectionScopeSig, ids, ready: true };
        }
        cacheIds(ids);
        return { sig: selectionScopeSig, ids, ready: true };
      });
      if (more.length > 0) {
        console.log(
          `[deals] searchId=${selectionScopeSig} append ${more.length} → ${fixedSelection.ids.length + more.length} shown (kept first ${fixedSelection.ids.length})`,
        );
      }
      return;
    }

    const restored =
      fixedDealSelections.get(fixedSelectionSig) ??
      lookupCachedFixedIds(selectionScopeSig, pricingCohortSig);
    if (restored?.length) {
      // Grow a shorter cached list up to the requested page size without
      // reordering the prefix (Back with n=20 after a prior n=10 freeze).
      let ids = restored;
      if (ids.length < selectionTarget) {
        const existing = new Set(ids);
        const more = selectFixedDeals(
          pool.filter((ranked) => !existing.has(ranked.destination.id)),
          selectionTarget - ids.length,
        ).map((ranked) => ranked.destination.id);
        ids = [...ids, ...more];
      }
      // Several of this effect's own dependencies (filteredDestinations,
      // windowForDestination) are rebuilt with new references on every render
      // regardless of content, so this effect refires every render even when
      // nothing material changed. Skipping the setState call when the sig and
      // ids are already current breaks that render -> effect -> setState ->
      // render cycle instead of feeding it — without this guard the page
      // hits React's "Maximum update depth exceeded" and re-renders forever.
      setFixedSelection((prev) => {
        const sameIds =
          prev.ids.length === ids.length &&
          prev.ids.every((id, i) => id === ids[i]);
        if (
          prev.ready &&
          prev.sig === selectionScopeSig &&
          sameIds
        ) {
          return prev;
        }
        cacheIds(ids);
        return { sig: selectionScopeSig, ids, ready: true };
      });
      return;
    }
    const ids = selectFixedDeals(pool, selectionTarget).map(
      (ranked) => ranked.destination.id,
    );
    setFixedSelection((prev) => {
      if (
        prev.ready &&
        prev.sig === selectionScopeSig &&
        prev.ids.length === ids.length &&
        prev.ids.every((id, i) => id === ids[i])
      ) {
        return prev;
      }
      cacheIds(ids);
      return { sig: selectionScopeSig, ids, ready: true };
    });
    console.log(
      `[deals] searchId=${selectionScopeSig} ${pool.length} candidates → ${ids.length} shown dropReason=${ids.length < visibleCount ? "insufficient_candidates" : "none"}`,
    );
    pool.slice(0, visibleCount + 5).forEach((ranked, index) => {
      const shown = ids.includes(ranked.destination.id);
      console.log(JSON.stringify({
        event: "deal_candidate_selection",
        searchId: selectionScopeSig,
        spot: ranked.best.spot.name,
        candidateRank: index + 1,
        cacheKey: origin
          ? `${origin}→${representativeAirport(ranked.destination)}→${effectiveDepart.slice(0, 7)}→${isFlexMode ? flexTripLen : tripDays}d`
          : null,
        cacheHit: false,
        cacheAgeMinutes: null,
        liveRequestStarted: false,
        liveRequestMs: null,
        liveResult: null,
        dropReason: shown ? null : "below_display_cut",
      }));
    });
  }, [
    pricingCohortReady,
    windRankingReady,
    pricingCohort.ids,
    pricingCohortSig,
    origin,
    fixedSelectionSig,
    selectionScopeSig,
    fixedSelection.ready,
    fixedSelection.ids,
    fixedSelection.sig,
    filteredDestinations,
    visibleCount,
    selectionTarget,
    effectiveDepart,
    isFlexMode,
    flexTripLen,
    tripDays,
  ]);
  // Stay ready for the current cohort even while visibleCount grows (Load more)
  // and when windRankingSig drifts (price sort / loading flicker). Unreadying
  // on a scope growth emptied displayDestinations and jumped scroll to top.
  const fixedSelectionReady =
    fixedSelection.ready &&
    fixedSelection.ids.length > 0 &&
    isSameCohortFixedSig(
      fixedSelection.sig,
      pricingCohortSig,
      selectionScopeSig,
    );

  // Destinations past the visible page that still get a live quote (main
  // airport only) to backfill cards hidden for "no flights".
  const LIVE_REFRESH_BACKFILL = 3;
  const selectedPriceRoutes = useMemo(() => {
    if (!origin || !fixedSelectionReady) return [];
    if (isSingleSpotFlex) return priceRoutes.slice(0, visibleCount);
    const destinationById = new Map(
      pricingDestinations.map((ranked) => [ranked.destination.id, ranked]),
    );
    // Live-refresh budget (Duffel free tier ≈ 10–15 searches/min):
    //   1. every visible card's main airport,
    //   2. then the visible cards' alternate airports,
    //   3. then main airports of a few backfill destinations, so a card hidden
    //      for "no flights" is replaced by an already-quoted neighbour.
    // The old visible+full-stride × every-airport queue (20–40 routes) ran
    // into Duffel 429s and left most cards on estimates.
    // Refresh the cards actually on screen (the frozen selection), not the
    // estimate-only ranking: once cached fares reorder the list those two
    // differ, and a rendered card outside the estimate top-N never got a live
    // search and sat on "est." forever.
    const ids = fixedSelection.ids.slice(0, selectionTarget);
    const shown = new Set(ids);
    const backfillIds = (
      filteredEstimateDestinations.length > 0
        ? filteredEstimateDestinations
        : filteredDestinations
    )
      .map((ranked) => ranked.destination.id)
      .filter((id) => !shown.has(id) && destinationById.has(id))
      .slice(0, LIVE_REFRESH_BACKFILL);
    const routesFor = (id: string, index: number, withAlternates: boolean) => {
      const ranked = destinationById.get(id);
      if (!ranked) return [];
      const window = windowForDestination(id);
      const airports = pricingAirportsForDestination(
        representativeAirport(ranked.destination),
        ranked.destination.spots,
      );
      return (withAlternates ? airports : airports.slice(0, 1)).map((destination, a) => ({
        origin,
        destination,
        depart: window.depart,
        returnDate: window.returnDate,
        // Main airports of visible cards first, then their alternates, then
        // backfill — the refresh queue runs in livePriority order.
        livePriority: a === 0 ? index : ids.length + LIVE_REFRESH_BACKFILL + index,
        candidateRank: index + 1,
        spot: ranked.best.spot.name,
        destinationId: id,
      }));
    };
    return [
      ...ids.flatMap((id, i) => routesFor(id, i, true)),
      ...backfillIds.flatMap((id, i) => routesFor(id, ids.length + i, false)),
    ];
  }, [
    origin,
    fixedSelectionReady,
    fixedSelection.ids,
    isSingleSpotFlex,
    priceRoutes,
    visibleCount,
    selectionTarget,
    pricingDestinations,
    windowForDestination,
    filteredDestinations,
    filteredEstimateDestinations,
  ]);

  const {
    updates: refreshedPrices,
    noFlight: refreshedNoFlight,
    unreliable: refreshedUnreliable,
    rateLimited: refreshedRateLimited,
    unreliableEstimateUsd: refreshedUnreliableEstimateUsd,
    settled: refreshSettled,
  } = useFlightPricesRefresh(selectedPriceRoutes, maxStops, currency);

  // Per-card "Checking fare": only destinations whose own live lookups are
  // still queued or in flight. Before, every estimate card said "Checking
  // fare" until the slowest route of the whole queue finished.
  const {
    livePendingDestIds,
    liveNoFareDestIds,
    liveUnreliableDestIds,
    liveRateLimitedDestIds,
    liveHiddenFareEstimateUsd,
    liveSettledDestIds,
  } = useMemo(() => {
    const pending = new Set<string>();
    // The live lookup for this destination is over: a fare landed on some
    // airport, or every airport answered (fare / none / unreliable), or the
    // whole refresh pass (incl. its retry) finished. Cards only stop showing
    // "Searching fares" once their destination is in here.
    const settled = new Set<string>();
    // Every airport of the destination was live-quoted and came back with
    // no bookable fare: show "No flights found", not an invented estimate.
    const noFare = new Set<string>();
    // Subset of noFare where at least one airport's quote was hidden as an
    // outlier: the card says "Fare hidden", not "No flights found".
    const unreliableOnly = new Set<string>();
    // No airport priced and at least one was throttled (not "no flights"):
    // the card says fares are busy rather than claiming there are none.
    const rateLimitedDests = new Set<string>();
    const hiddenEstimate = new Map<string, number>();
    const byDest = new Map<string, string[]>();
    for (const r of selectedPriceRoutes) {
      if (!("destinationId" in r) || !r.destinationId) continue;
      const keys = byDest.get(r.destinationId) ?? [];
      keys.push(routeKey({ ...r, maxStops }));
      byDest.set(r.destinationId, keys);
    }
    for (const [destId, keys] of byDest) {
      const priced = keys.some((k) => refreshedPrices.has(k));
      const unresolved = keys.some(
        (k) =>
          !refreshedPrices.has(k) &&
          !refreshedNoFlight.has(k) &&
          !refreshedUnreliable.has(k),
      );
      if (!priced && unresolved && !refreshSettled) pending.add(destId);
      if (priced || !unresolved || refreshSettled) settled.add(destId);
      // Any throttled airport is enough: an alternate airport that ended in
      // api_error (no verdict) must not hide that a real throttle is the cause.
      if (!priced && keys.some((k) => refreshedRateLimited.has(k))) {
        rateLimitedDests.add(destId);
      }
      const allNoFare = keys.every(
        (k) => refreshedNoFlight.has(k) || refreshedUnreliable.has(k),
      );
      if (allNoFare) {
        noFare.add(destId);
        if (keys.some((k) => refreshedUnreliable.has(k))) {
          unreliableOnly.add(destId);
          // Lowest typical fare across the destination's hidden quotes.
          const estimates = keys
            .map((k) => refreshedUnreliableEstimateUsd.get(k))
            .filter((v): v is number => v != null);
          if (estimates.length > 0) hiddenEstimate.set(destId, Math.min(...estimates));
        }
      }
    }
    return {
      livePendingDestIds: pending,
      liveNoFareDestIds: noFare,
      liveUnreliableDestIds: unreliableOnly,
      liveRateLimitedDestIds: rateLimitedDests,
      liveHiddenFareEstimateUsd: hiddenEstimate,
      liveSettledDestIds: settled,
    };
  }, [
    refreshSettled,
    selectedPriceRoutes,
    maxStops,
    refreshedPrices,
    refreshedNoFlight,
    refreshedUnreliable,
    refreshedRateLimited,
    refreshedUnreliableEstimateUsd,
  ]);

  // "No flights found" destinations are left off the list. A hidden outlier
  // ("Fare hidden", usually ~$X) is still a real fare and stays.
  const hiddenNoFareDestIds = useMemo(() => {
    const hidden = new Set<string>();
    if (!origin || isSingleSpotFlex) return hidden;
    for (const id of liveNoFareDestIds) {
      if (!liveUnreliableDestIds.has(id)) hidden.add(id);
    }
    return hidden;
  }, [origin, isSingleSpotFlex, liveNoFareDestIds, liveUnreliableDestIds]);
  const hiddenInSelection = useMemo(
    () =>
      fixedSelection.ids
        .slice(0, selectionTarget)
        .filter((id) => hiddenNoFareDestIds.has(id)).length,
    [fixedSelection.ids, selectionTarget, hiddenNoFareDestIds],
  );
  // Backfill only once the current refresh pass has settled: growing the
  // route list restarts the pass, and doing that per hidden card aborted
  // in-flight quotes over and over. Capped so a search with no fares at all
  // stops after one extra page of Duffel lookups.
  useEffect(() => {
    if (!refreshSettled) return;
    const want = Math.min(hiddenInSelection, NO_FARE_BACKFILL_MAX);
    if (want <= noFareBackfillCount) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- grows the frozen selection after a settled refresh pass; guarded so it only ever increases.
    setNoFareBackfill({ sig: noFareBackfillSig, count: want });
  }, [refreshSettled, hiddenInSelection, noFareBackfillCount, noFareBackfillSig]);
  useEffect(() => {
    setRefreshSnapshot((current) =>
      current.scope === fareScope &&
      current.prices === refreshedPrices &&
      current.noFlight === refreshedNoFlight &&
      current.unreliable === refreshedUnreliable
        ? current
        : {
            scope: fareScope,
            prices: refreshedPrices,
            noFlight: refreshedNoFlight,
            unreliable: refreshedUnreliable,
          },
    );
  }, [refreshedPrices, refreshedNoFlight, refreshedUnreliable, fareScope]);

  // Warm cache hits skip the live pass for progress metrics. Reveal no longer
  // waits on this — estimates cover chips until a real fare hydrates.
  const selectedRoutesHaveCachedFares =
    selectedPriceRoutes.length > 0 &&
    selectedPriceRoutes.every((r) => {
      const key = routeKey({ ...r, maxStops });
      return (cardPrices.get(key) ?? null) != null;
    });

  // Live APIs enrich this fixed cohort; they never decide whether a card exists.
  // Cache misses remain visible and can be filled by the quiet refresh.
  const confirmedPricingByPriority = useMemo(
    () =>
      pricingDestinations.map((ranked) => {
        if (!origin) return false;
        const window = windowForDestination(ranked.destination.id);
        const hit = cheapestDealPrice({
          origin,
          primaryAirport: representativeAirport(ranked.destination),
          spots: ranked.destination.spots,
          depart: window.depart,
          returnDate: window.returnDate,
          maxStops,
          cardPrices,
        });
        const quote = hit.price;
        return quote != null && passesFlightResultFilters(true, quote, {
          maxPriceUsd,
          maxDurationHrs,
        });
      }),
    [
      pricingDestinations,
      origin,
      windowForDestination,
      maxStops,
      cardPrices,
      maxPriceUsd,
      maxDurationHrs,
    ],
  );
  const displayDestinations = useMemo(() => {
    const metrics = (r: (typeof filteredDestinations)[number]) =>
      destinationDealMetrics(r, cardPrices);

    if (!origin) {
      return orderVisibleDealRows({
        cohortRows: filteredDestinations,
        sortMode,
        rankedOrder: filteredDestinations,
        metrics,
        pageSize: visibleCount,
      });
    }
    if (!fixedSelectionReady) return [];

    const byId = new Map(
      [...filteredEstimateDestinations, ...filteredDestinations].map(
        (ranked) => [ranked.destination.id, ranked],
      ),
    );
    const cohortRows = fixedSelection.ids
      .filter((id) => !hiddenNoFareDestIds.has(id))
      .map((id) => byId.get(id))
      .filter(
        (ranked): ranked is (typeof filteredDestinations)[number] => !!ranked,
      );

    // fixedSelection.ids grows append-only in PAGINATION_STRIDE pages, so
    // ordering page by page keeps Load more from interleaving the new cards
    // among the ones the reader has already scrolled past.
    return orderVisibleDealRows({
      cohortRows,
      sortMode,
      rankedOrder: filteredDestinations,
      metrics,
      pageSize: visibleCount,
      pageStride: PAGINATION_STRIDE,
    });
  }, [
    filteredDestinations,
    filteredEstimateDestinations,
    origin,
    fixedSelectionReady,
    fixedSelection.ids,
    hiddenNoFareDestIds,
    sortMode,
    destinationDealMetrics,
    cardPrices,
    visibleCount,
  ]);

  // OBS-02: log the top-3 of the list the page actually RENDERS, with the
  // same ridePct the cards display. Logging any upstream pool here makes the
  // console contradict the page — which misdirected a ranking-bug hunt once.
  // Prices may not have arrived yet, so the score is wind-only until they do.
  useEffect(() => {
    if (displayDestinations.length === 0) return;
    displayDestinations.slice(0, 3).forEach((r, i) => {
      const ridePct = Math.round(ridePctOf(r.best));
      const score = calculateWindDealScore({ ridePct, flightCost: null });
      console.log(
        `[deals][OBS-02] rank=${i + 1} spot=${r.best.spot.name} windScore=${r.best.windScore} ridePct=${ridePct} windValueStars=${score.displayStars}`
      );
    });
  }, [displayDestinations, ridePctOf]);

  // Pagination is literal: show up to the requested page size. Wind quality
  // controls order, not whether a result is allowed to exist.
  const pageLimit = visibleCount;

  const pricingSearchLimit = isSingleSpotFlex
    ? singleSpotFlexOptions.length
    : pricingDestinations.length;
  const confirmedPriceCount = isSingleSpotFlex
    ? confirmedSingleSpotOptions.length
    : displayDestinations.length;
  const confirmedPriceTarget = Math.min(
    visibleCount,
    isSingleSpotFlex
      ? sortedSingleSpotOptions.length
      : pricingSearchLimit,
  );
  const requiredSearchCount = useMemo(() => {
    const confirmed = isSingleSpotFlex
      ? singleSpotFlexOptions.map((option) => {
          if (!origin || !singleSpotForFlex) return false;
          const hit = cheapestDealPrice({
            origin,
            primaryAirport: singleSpotForFlex.nearestAirport,
            spots: [singleSpotForFlex],
            depart: option.departISO,
            returnDate: option.returnISO,
            maxStops,
            cardPrices,
          });
          return hit.price != null;
        })
      : confirmedPricingByPriority;
    return requiredColdSearchCount(
      confirmed,
      confirmedPriceTarget,
      pricingSearchLimit,
    );
  }, [
    isSingleSpotFlex,
    singleSpotFlexOptions,
    origin,
    singleSpotForFlex,
    maxStops,
    cardPrices,
    confirmedPricingByPriority,
    confirmedPriceTarget,
    pricingSearchLimit,
  ]);
  const visibleFareCoverage = {
    done: Math.min(confirmedPriceCount, confirmedPriceTarget),
    target: confirmedPriceTarget,
  };

  // Provider refreshes never re-sort the snapshot. They only replace the
  // fare content on an existing card.

  // Route-outcome progress for wave scheduling. Only confirmed price values
  // become cards; null outcomes merely let the scheduler advance.
  const priceProgress = useMemo(() => {
    if (!origin) return { done: 0, target: 0 }; // no origin = no flight calls
    const keys = priceRoutes.map((r) => routeKey({ ...r, maxStops }));
    const done = keys.filter((k) => cardPrices.has(k)).length;
    return { done, target: keys.length };
  }, [origin, priceRoutes, cardPrices, maxStops]);

  // Used by the background wave scheduler and final exhaustion state.
  const allKeysDone =
    priceProgress.target > 0 && priceProgress.done === priceProgress.target;
  // `settled` is authoritative through the retry pass. The all-keys fallback
  // covers rare same-length route churn where the batch signature changes
  // after every route has finished and `settled` cannot latch to the new sig.
  const initialPriceBatchSettled =
    pricesSettled || (allKeysDone && !pricesLoading);
  const priceSearchExhausted =
    !pricingCohortReady
      ? false
      : pricingSearchLimit === 0
      ? !pricesLoading && (!isMonthFlex || tpMonthReady)
      : coldPricedCount >= requiredSearchCount && initialPriceBatchSettled;
  const backgroundPricingActive = false;

  // When live pricing exhausts (429 cascade) but wind ranking succeeded, keep
  // the page usable — show wind-ranked cards with "—" prices instead of a blank
  // "No confirmed fares" wall. displayDestinations can empty when fixedSelection
  // ids no longer resolve in filteredDestinations after null price resolution.
  const showWindPriceFallback = shouldShowWindPriceFallback({
    hasOrigin: !!origin,
    priceSearchExhausted,
    visibleCount: displayDestinations.length,
    filteredCount: filteredDestinations.length,
    hiddenNoFareCount: hiddenNoFareDestIds.size,
  });

  // Published score map matches published order: estimates until fares
  // settle, then the live blend — so the number on the card is the sort key.
  const publishedWindValueByDestId = useMemo(() => {
    const map = new Map<string, number>();
    for (const ranked of dedupedDestinations) {
      map.set(
        ranked.destination.id,
        destinationDealMetrics(ranked, cardPrices).windValueSort,
      );
    }
    return map;
  }, [dedupedDestinations, destinationDealMetrics, cardPrices]);

  const cardsToRender = useMemo(() => {
    const list =
      displayDestinations.length > 0
        ? displayDestinations
        : showWindPriceFallback
          ? filteredDestinations.filter(
              (ranked) => !hiddenNoFareDestIds.has(ranked.destination.id),
            )
          : [];
    return list.slice(0, pageLimit);
  }, [
    displayDestinations,
    showWindPriceFallback,
    filteredDestinations,
    hiddenNoFareDestIds,
    pageLimit,
  ]);
  const singleSpotCardsToRender = useMemo(() => {
    const confirmed = confirmedSingleSpotOptions.slice(0, visibleCount);
    if (confirmed.length > 0) return confirmed;
    if (origin && priceSearchExhausted && sortedSingleSpotOptions.length > 0) {
      return sortedSingleSpotOptions.slice(0, visibleCount);
    }
    return confirmed;
  }, [
    confirmedSingleSpotOptions,
    visibleCount,
    origin,
    priceSearchExhausted,
    sortedSingleSpotOptions,
  ]);

  // Gate the full-page loader on wind ranking and candidate preparation.
  // Live Duffel hydrates the visible page after reveal; cards show a labeled
  // estimate instead of a blank chip while that pass runs.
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
  // Load More expands the cohort without re-arming this latch; new rows still
  // price via refresh, but do not re-cover the whole page.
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
    if (loading || displayDestinations.length === 0 || firstResultsMeasuredRef.current) return;
    firstResultsMeasuredRef.current = true;
    console.log(`[deals] search_to_first_results_ms=${Math.round(performance.now() - searchStartedAtRef.current)}`);
  }, [loading, displayDestinations.length]);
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
  const visiblePricesSettled = visiblePricesReady({
    hasOrigin: !!origin,
    fixedSelectionReady,
    selectedRouteCount: selectedPriceRoutes.length,
    allSelectedHaveFares: selectedRoutesHaveCachedFares,
    refreshSettled,
  });
  const initialLoadState = {
    windLoading: loading,
    hasOrigin: !!origin,
    priceCandidatesReady:
      pricingCohortReady && (!origin || fixedSelectionReady),
    visiblePricesSettled,
  };
  const rawShow = shouldBlockInitialDeals(initialLoadState);
  const initialLoadValue = initialDealsLoadProgress(initialLoadState);
  // Restore reveal latch across /flights soft-nav remount so skeletons never
  // replace an already-shown card list (which also wiped scroll restoration).
  const [hasRevealed, setHasRevealed] = useState(() =>
    wasTripRevealed(tripContextSig),
  );
  useEffect(() => {
    setHasRevealed(wasTripRevealed(tripContextSig));
  }, [tripContextSig]);
  useEffect(() => {
    if (!hasRevealed && !rawShow) {
      markTripRevealed(tripContextSig);
      setHasRevealed(true);
    }
  }, [hasRevealed, rawShow, tripContextSig]);
  const showLoader = useMinDuration(!hasRevealed && rawShow, 400);

  // Save scroll (and the clicked card's rank) when leaving through any card
  // link — spot, destination, wind or /flights — and restore after cards are
  // back. Do not persist on pagehide — that fired on Back-to-home too and
  // made the next Find Deals reopen mid-list. The saved position is only
  // honoured when this history entry carries the matching token, i.e. the
  // user came Back to the entry they left from.
  // Prefer tripContextSig — paginationContextSig also includes sort/filters
  // that can drift on remount before state settles.
  const scrollStorageSig = tripContextSig;
  // Captured once per mount: later router.replace calls (Load more → `n=`)
  // rewrite history.state and drop the stamp.
  const returnScrollTokenRef = useRef<string | null>(null);
  const returnScrollTokenReadRef = useRef(false);
  const readReturnScroll = useCallback((sig: string): StoredScroll | null => {
    if (!returnScrollTokenReadRef.current) {
      returnScrollTokenReadRef.current = true;
      returnScrollTokenRef.current = readHistoryScrollToken();
    }
    const saved = readStoredScroll(sig);
    if (saved == null) return null;
    return saved.token === returnScrollTokenRef.current ? saved : null;
  }, []);
  useEffect(() => {
    const previousRestoration =
      typeof history !== "undefined" && "scrollRestoration" in history
        ? history.scrollRestoration
        : null;
    if (previousRestoration != null) {
      history.scrollRestoration = "manual";
    }
    const persist = (event: Event) => {
      const target = (event.target as Element | null) ?? null;
      const card = target?.closest?.("[data-deal-rank]");
      if (!card) return;
      // Same-origin card links only; external fare deep links open elsewhere.
      const link = target?.closest?.('a[href^="/"]');
      if (!link || !card.contains(link)) return;
      const anchorRank = Number(card.getAttribute("data-deal-rank"));
      const token = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
      writeStoredScroll(
        scrollStorageSig,
        window.scrollY,
        Number.isInteger(anchorRank) && anchorRank > 0 ? anchorRank : null,
        card.getAttribute("data-deal-id") || null,
        token,
      );
      stampHistoryScrollToken(token);
      // A later return in this same mount (bfcache-less soft nav remounts,
      // but be explicit) should honour the newest stamp.
      returnScrollTokenRef.current = token;
      returnScrollTokenReadRef.current = true;
    };
    document.addEventListener("click", persist, true);
    return () => {
      document.removeEventListener("click", persist, true);
      if (previousRestoration != null) {
        history.scrollRestoration = previousRestoration;
      }
    };
  }, [scrollStorageSig]);

  // Fresh Find Deals (no card-return marker): pin the window at 0 after
  // Next.js's layout-router scroll/focus pass so the heading stays fully
  // below the sticky header instead of inheriting a mid-page offset.
  // Skip once the user (or a card scroll-margin target) has moved into the
  // list — Next's bad offset is a small header-sized jump, not a full card.
  useEffect(() => {
    if (showLoader) return;
    if (readReturnScroll(scrollStorageSig) != null) return;
    let cancelled = false;
    const toTop = () => {
      if (cancelled) return;
      if (window.scrollY > window.innerHeight) return;
      window.scrollTo({ top: 0, left: 0, behavior: "auto" });
    };
    toTop();
    const raf = requestAnimationFrame(() => requestAnimationFrame(toTop));
    const t = window.setTimeout(toTop, 0);
    return () => {
      cancelled = true;
      cancelAnimationFrame(raf);
      window.clearTimeout(t);
    };
  }, [showLoader, scrollStorageSig, readReturnScroll]);

  useEffect(() => {
    if (showLoader) return;
    const cardCount = isSingleSpotFlex
      ? singleSpotCardsToRender.length
      : cardsToRender.length;
    if (cardCount === 0) return;
    const saved = readReturnScroll(scrollStorageSig);
    if (saved == null) return;
    // Wait until the restored page (or at least the anchor card) is painted so
    // scrollIntoView / scrollTo land on real layout height.
    const need = saved.anchorRank ?? Math.min(visibleCount, PAGINATION_STRIDE);
    if (cardCount < need && cardCount < visibleCount) return;

    let cancelled = false;
    // The reader taking over (scroll, tap, key) ends restoration at once.
    const stop = () => {
      cancelled = true;
      clearStoredScroll(scrollStorageSig);
    };
    const userEvents = ["wheel", "touchstart", "pointerdown", "keydown"] as const;
    for (const type of userEvents) {
      window.addEventListener(type, stop, { passive: true, once: true });
    }
    const restore = () => {
      if (cancelled) return;
      applyStoredScroll(saved);
    };
    restore();
    const raf = requestAnimationFrame(() => requestAnimationFrame(restore));
    // Keep re-anchoring past the first paint: fares and images hydrate over
    // the next couple of seconds on slow devices and move the anchor card.
    const timers = [50, 250, 600, 1200, 2000].map((ms) =>
      window.setTimeout(restore, ms),
    );
    const done = window.setTimeout(() => {
      restore();
      clearStoredScroll(scrollStorageSig);
    }, 3000);
    return () => {
      cancelled = true;
      cancelAnimationFrame(raf);
      for (const id of timers) window.clearTimeout(id);
      window.clearTimeout(done);
      for (const type of userEvents) window.removeEventListener(type, stop);
    };
  }, [
    showLoader,
    isSingleSpotFlex,
    singleSpotCardsToRender.length,
    cardsToRender.length,
    scrollStorageSig,
    visibleCount,
    readReturnScroll,
  ]);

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
  // Terminates when the visible target is filled with confirmed fares or every
  // candidate in the bounded cohort has been inspected.
  useEffect(() => {
    const advance = shouldAdvanceColdWave({
      isFlexMode,
      coldPricedCount,
      searchLimit: pricingSearchLimit,
      requiredSearchCount,
      priceRoutesLen: priceRoutes.length,
      pricesSettled,
      allKeysDone,
    });
    if (!advance) return;
    const id = setTimeout(() => {
      setColdPricedCount((n) => advanceColdCursor(n, pricingSearchLimit));
    }, COLD_WAVE_COOLDOWN_MS);
    return () => clearTimeout(id);
  }, [
    isFlexMode,
    pricesSettled,
    allKeysDone,
    setColdPricedCount,
    priceRoutes.length,
    coldPricedCount,
    pricingSearchLimit,
    requiredSearchCount,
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
      // Price nearest + altAirports; card picks the cheapest.
      const destAirports = pricingAirportsForSpot(singleSpotForFlex);
      next = singleSpotFlexOptions
        .flatMap((opt, index) =>
          destAirports.map((destination) => ({
            origin,
            destination,
            depart: opt.departISO,
            returnDate: opt.returnISO,
            livePriority: index,
          })),
        )
        .sort((a, b) => a.depart.localeCompare(b.depart) || a.destination.localeCompare(b.destination));
    } else if (isMonthFlex && !tpMonthReady) {
      // Month-flex: hold the fan-out until the TP month sweep resolves.
      // Pricing the placeholder Saturday anchors first would double-fetch —
      // every key changes the moment the real TP dates replace them.
      next = [];
    } else {
      // Build the pricing cohort from the price-INDEPENDENT wind ranking. A
      // price-aware display reorder must never swap fresh destinations into an
      // active provider wave; that previously bypassed the cooldown and caused
      // an unbounded cold-origin cascade.
      //
      // Multi-destination flex searches live-price ONE primary week per
      // destination. Five cards used to expand into as many as 15 Duffel calls,
      // exhausting the observed 10-15/minute budget before the first page was
      // covered. Alternate weeks remain available to the cheap month-window
      // lookup, but do not multiply the live fallback fan-out.
      //
      // PR D: also fan out altAirports (≤150 km) so the card can take the
      // cheapest of nearest + alts (e.g. Punta Penne BDS/BRI).
      next = pricingDestinations
        .flatMap((r, index) => {
          const airports = pricingAirportsForDestination(
            representativeAirport(r.destination),
            r.destination.spots,
          );
          const livePriority = index;
          const candidates = candidateWindowsByDestination.get(r.destination.id);
          const window = candidates && candidates.length > 0
            ? { depart: candidates[0].depart, returnDate: candidates[0].returnDate }
            : { depart: effectiveDepart, returnDate: effectiveReturn };
          return airports.map((destination) => ({
            origin,
            destination,
            depart: window.depart,
            returnDate: window.returnDate,
            livePriority,
            spot: r.best.spot.name,
            candidateRank: index + 1,
          }));
        })
        .sort(
          (a, b) =>
            (a.livePriority ?? 0) - (b.livePriority ?? 0) ||
            a.destination.localeCompare(b.destination) ||
            a.depart.localeCompare(b.depart),
        );
    }

    // Cache-batch discovery must see the FULL pricing cohort so fixedSelection
    // can become ready (loader gate). Cold-wave pacing applies only to live
    // Duffel refresh via selectedPriceRoutes — slicing priceRoutes here made
    // routePoolReady (len >= cohort) permanently false and stuck the page at 70%.

    setPriceRoutes((prev) => {
      if (prev.length !== next.length) return next;
      for (let i = 0; i < next.length; i++) {
        const a = prev[i];
        const b = next[i];
        if (
          a.origin !== b.origin ||
          a.destination !== b.destination ||
          a.depart !== b.depart ||
          a.returnDate !== b.returnDate ||
          a.livePriority !== b.livePriority
        ) {
          return next;
        }
      }
      return prev;
    });
  }, [
    pricingDestinations,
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
      <TopNav activeTab="explore" />

      {/* data-deals-page: pairs with globals.html:has rule to disable scroll
          anchoring while Load more appends cards (otherwise Chromium jumps). */}
      <main className="pt-16 pb-16 min-h-screen relative" data-deals-page="">
        {/* Hero — sits on top of the page-wide wash. No own background,
            no border-bottom, so it dissolves into the body instead of
            slamming a horizontal line across the page. */}
        <section className="relative">

          <div className="relative px-6 md:px-12 pt-8 pb-12 max-w-6xl mx-auto w-full">
            {/* Back link sits self-aligned left so it doesn't fight with
                the centered heading below. */}
            <button
              type="button"
              onClick={() => router.push("/")}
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
                      onChange={(iata) => {
                        setOrigin(iata);
                        pushParams((p) => {
                          const code = (iata || "").trim().toUpperCase();
                          p.delete("origin");
                          if (/^[A-Z]{3}$/.test(code)) p.set("from", code);
                          else p.delete("from");
                        });
                      }}
                      onFocus={() => {
                        if (!origin && !location) requestLocation();
                      }}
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
                    sm:absolute sm:bottom-auto sm:inset-x-auto sm:right-0 sm:top-[calc(100%+8px)]
                    sm:w-[32rem] sm:max-w-[calc(100vw-2rem)] sm:rounded-2xl
                    bg-surface-container-high border border-outline-variant/30 shadow-2xl
                    max-h-[85vh] sm:max-h-[min(85vh,calc(100vh-8rem))] overflow-y-auto
                    flex flex-col gap-6 p-6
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
                  <FilterGroup label="Currency">
                    <CurrencyFilterSelect
                      value={currencyOverride}
                      autoLabel={
                        isAuto
                          ? `Auto (${currency}${signalLabel ? ` · ${signalLabel}` : ""})`
                          : `Auto (${currency})`
                      }
                      onChange={setDisplayCurrency}
                    />
                  </FilterGroup>

                  <FilterGroup label="Rideable wind">
                    <div className="flex flex-col gap-1.5 w-full">
                      <span className="text-[10px] text-on-surface-variant/70">
                        Min kts counting toward daylight ride %
                      </span>
                      <div className="flex flex-wrap gap-1.5">
                        {RIDE_KTS_OPTIONS.map((kts) => (
                          <FilterChip
                            key={kts}
                            active={rideKtsPref === kts}
                            onClick={() =>
                              pushParams((p) => {
                                if (kts === 12) p.delete("ride_kts");
                                else p.set("ride_kts", String(kts));
                              })
                            }
                          >
                            {kts}+ kts
                          </FilterChip>
                        ))}
                      </div>
                    </div>
                  </FilterGroup>

                  <FilterGroup label="Temperature">
                    <div className="flex flex-col gap-1.5 w-full">
                      <span className="text-[10px] text-on-surface-variant/70">
                        Ranked by wind. Cold means under {COLD_TRIP_C}°C by day
                      </span>
                      <div className="flex flex-wrap gap-1.5">
                        <FilterChip
                          active={!warmOnly}
                          onClick={() => pushParams((p) => p.delete("warm"))}
                        >
                          Include cold spots
                        </FilterChip>
                        <FilterChip
                          active={warmOnly}
                          onClick={() => pushParams((p) => p.set("warm", "1"))}
                        >
                          Warm only
                        </FilterChip>
                      </div>
                    </div>
                  </FilterGroup>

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
                            <option key={s.id} value={s.id}>{countryRepeatsName(s.name, s.country) ? s.name : `${s.name} (${s.country})`}</option>
                          ))}
                        </select>
                      )}
                    </div>
                  </FilterGroup>

                  {/* Trip dates with flex duration chips */}
                  <FilterGroup label="Trip dates">
                    <div className="flex flex-col gap-3 w-full">
                      {FLEX_DATES_ENABLED && (
                      <>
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
                            {allowedMonthIdxs
                              ? `Showing best ${tripLenParam || 7}-day windows in the selected month`
                              : tripLenParam
                                ? `Showing best ${tripLenParam}-day windows in the next 6 months`
                                : "Showing best 7-day windows (default)"}
                          </p>
                        )}
                      </div>

                      {/* Flex month — same months= URL param the home-page
                          When popover writes. Single-select (tap again =
                          Any) so we stay inside the warmed Saturday-window
                          pricing set. Hidden once specific dates override. */}
                      {!departStr && !returnStr && (
                        <div>
                          <span className="text-[10px] uppercase font-bold text-on-surface-variant/70 tracking-widest block mb-1.5">
                            Month
                          </span>
                          <div className="grid grid-cols-3 gap-1.5">
                            <button
                              type="button"
                              onClick={() =>
                                pushParams((p) => {
                                  p.delete("months");
                                  p.delete("depart");
                                  p.delete("return");
                                  p.delete("date_mode");
                                })
                              }
                              className={`px-2 py-2 rounded-lg text-xs font-medium border transition-colors ${
                                !allowedMonthIdxs
                                  ? "bg-primary text-on-primary border-primary"
                                  : "bg-surface-container/40 text-on-surface border-white/10 hover:border-primary/40"
                              }`}
                            >
                              Any
                            </button>
                            {upcomingFlexMonths.map(({ monthIdx, label, year }) => {
                              const active = !!allowedMonthIdxs?.has(monthIdx);
                              return (
                                <button
                                  key={`${label}-${year}`}
                                  type="button"
                                  onClick={() =>
                                    pushParams((p) => {
                                      p.delete("depart");
                                      p.delete("return");
                                      p.delete("date_mode");
                                      if (active) p.delete("months");
                                      else p.set("months", monthIdxToAbbrev(monthIdx));
                                    })
                                  }
                                  className={`px-2 py-2 rounded-lg text-xs font-medium border transition-colors ${
                                    active
                                      ? "bg-primary text-on-primary border-primary"
                                      : "bg-surface-container/40 text-on-surface border-white/10 hover:border-primary/40"
                                  }`}
                                >
                                  {label}
                                  <span
                                    className={`block text-[10px] ${
                                      active ? "text-on-primary/80" : "text-on-surface-variant/60"
                                    }`}
                                  >
                                    {year}
                                  </span>
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      )}

                      </>
                      )}

                      {/* Specific date override */}
                      <div>
                        <span className="text-[10px] uppercase font-bold text-on-surface-variant/70 tracking-widest block mb-1.5">
                          {FLEX_DATES_ENABLED ? "Specific dates (optional)" : "Travel dates"}
                        </span>
                        <div className="grid grid-cols-2 gap-2">
                          <label className="flex flex-col gap-1">
                            <span className="text-[10px] uppercase font-bold text-on-surface-variant tracking-widest">
                              Depart
                            </span>
                            <input
                              type="date"
                              value={dateDraft.depart}
                              onChange={(e) => {
                                const value = e.target.value;
                                setDateDraft((d) => ({ ...d, depart: value }));
                                debouncedCommitDates({ depart: value, ret: dateDraft.ret });
                              }}
                              onBlur={(e) => {
                                if (dateCommitTimeoutRef.current) clearTimeout(dateCommitTimeoutRef.current);
                                commitDates({ depart: e.target.value, ret: dateDraft.ret });
                              }}
                              onKeyDown={(e) => {
                                if (e.key === "Enter") {
                                  if (dateCommitTimeoutRef.current) clearTimeout(dateCommitTimeoutRef.current);
                                  commitDates({ depart: e.currentTarget.value, ret: dateDraft.ret });
                                  e.currentTarget.blur();
                                }
                              }}
                              className="bg-surface-container border border-outline-variant/40 rounded-md px-2 py-1.5 text-sm text-on-surface outline-none focus:border-primary"
                            />
                          </label>
                          <label className="flex flex-col gap-1">
                            <span className="text-[10px] uppercase font-bold text-on-surface-variant tracking-widest">
                              Return
                            </span>
                            <input
                              type="date"
                              value={dateDraft.ret}
                              min={dateDraft.depart || undefined}
                              onChange={(e) => {
                                const value = e.target.value;
                                setDateDraft((d) => ({ ...d, ret: value }));
                                debouncedCommitDates({ depart: dateDraft.depart, ret: value });
                              }}
                              onBlur={(e) => {
                                if (dateCommitTimeoutRef.current) clearTimeout(dateCommitTimeoutRef.current);
                                commitDates({ depart: dateDraft.depart, ret: e.target.value });
                              }}
                              onKeyDown={(e) => {
                                if (e.key === "Enter") {
                                  if (dateCommitTimeoutRef.current) clearTimeout(dateCommitTimeoutRef.current);
                                  commitDates({ depart: dateDraft.depart, ret: e.currentTarget.value });
                                  e.currentTarget.blur();
                                }
                              }}
                              className="bg-surface-container border border-outline-variant/40 rounded-md px-2 py-1.5 text-sm text-on-surface outline-none focus:border-primary"
                            />
                          </label>
                        </div>
                        {FLEX_DATES_ENABLED && (departStr || returnStr) && (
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
                            p.delete("ride_kts");
                            p.delete("min_ride");
                            p.delete("max_price");
                            p.delete("max_stops");
                            p.delete("max_dur");
                            p.delete("water");
                            p.delete("skill");
                            p.delete("dest_type");
                            p.delete("dest");
                            p.delete("months");
                            p.delete("currency");
                            p.delete("warm");
                          });
                          setFilterCurrency(null);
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

        {/* Effective ride threshold — preference, optionally lowered by quiver. */}
        <div className="max-w-6xl mx-auto px-6 md:px-12 mb-2">
          <span className="inline-flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-widest text-primary/70">
            <span className="material-symbols-outlined text-[12px] leading-none">air</span>
            {rideableThreshold < rideKtsPref
              ? `Ride % at ${rideableThreshold}+ kts · quiver below ${rideKtsPref} kt pref`
              : `Ride % · daylight hours at ${rideableThreshold}+ kts`}
          </span>
        </div>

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
        <div className="px-6 md:px-12 pb-12 md:pb-16 max-w-6xl mx-auto w-full">
          {!showLoader && showWindPriceFallback && (
            <div className="mb-4 rounded-xl border border-outline-variant/30 bg-surface-container-high/60 px-4 py-3 text-sm text-on-surface-variant">
              Flight prices are temporarily unavailable — showing wind-ranked
              destinations. Prices may appear after a refresh.
            </div>
          )}
          {/* Beyond-horizon banner: fixed dates past the 14-day live forecast
              are ranked on historical monthly wind, not a forecast. Say so —
              presenting averages as a forecast would oversell the wind. */}
          {!showLoader && !isFlexMode && usingClimatology && activeSpots.length > 0 && (
            <div
              data-testid="climatology-banner"
              className="mb-6 flex items-start gap-3 rounded-xl border border-primary/20 bg-primary/5 px-4 py-3 text-sm text-on-surface-variant"
            >
              <span className="material-symbols-outlined text-primary text-xl shrink-0">history</span>
              {liveWindFailed ? (
                <p>
                  <span className="font-bold text-on-surface">
                    Typical {tripWindow.start.toLocaleDateString(undefined, { month: "long" })} wind
                  </span>{" "}
                  — the live forecast is unavailable right now, so spots are ranked on historical
                  wind for that month. Refresh in a few minutes for the live forecast.
                </p>
              ) : (
                <p>
                  <span className="font-bold text-on-surface">
                    Typical {tripWindow.start.toLocaleDateString(undefined, { month: "long" })} wind
                  </span>{" "}
                  — your trip is {beyondHorizonInfo.daysOut} days out, past the 14-day forecast, so spots
                  are ranked on historical wind for that month. Live forecast from{" "}
                  {(() => {
                    const d = new Date(tripWindow.start);
                    d.setDate(d.getDate() - LAST_FORECAST_DAY_OFFSET);
                    return d.toLocaleDateString(undefined, { month: "short", day: "numeric" });
                  })()}
                  .
                </p>
              )}
            </div>
          )}

          {/* Trip straddles the forecast horizon: forecast days + typical
              days (blendForecastWithClimatology). Say where the line is. */}
          {!showLoader &&
            !isFlexMode &&
            !usingClimatology &&
            activeSpots.some((r) => (r.typicalDays ?? 0) > 0) && (
              <div
                data-testid="blend-banner"
                className="mb-6 flex items-start gap-3 rounded-xl border border-primary/20 bg-primary/5 px-4 py-3 text-sm text-on-surface-variant"
              >
                <span className="material-symbols-outlined text-primary text-xl shrink-0">
                  partly_cloudy_day
                </span>
                <p>
                  <span className="font-bold text-on-surface">
                    Live forecast through{" "}
                    {beyondHorizonInfo.horizonEnd.toLocaleDateString(undefined, {
                      month: "short",
                      day: "numeric",
                    })}
                  </span>{" "}
                  — later trip days use typical wind for that time of year.
                </p>
              </div>
            )}

          <div className="grid grid-cols-1 gap-4">
            {showLoader ? (
              <>
                <div className="mb-4 max-w-sm">
                  <ProgressBar
                    value={initialLoadValue}
                    label={
                      loading
                        ? "Checking wind conditions…"
                        : !initialLoadState.priceCandidatesReady
                          ? "Preparing deals…"
                          : "Fetching flight prices…"
                    }
                  />
                </div>
                <DealCardSkeleton />
                <DealCardSkeleton />
                <DealCardSkeleton />
                <nav
                  aria-label="Top kite spots this month"
                  className="mt-10 border-t border-outline-variant/20 pt-8"
                >
                  <h2 className="text-sm font-bold text-on-surface mb-3">
                    Top spots this month
                  </h2>
                  <ul className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 text-sm">
                    {seoRankedSpots.map((spot) => (
                      <li key={spot.id}>
                        <Link
                          href={`/spots/${spot.id}`}
                          className="text-primary hover:underline"
                        >
                          {spotPlaceLabel(spot.name, spot.country)}
                        </Link>
                      </li>
                    ))}
                  </ul>
                </nav>
              </>
            ) : isSingleSpotFlex && singleSpotForFlex && filteredDestinations[0] ? (
              // Single-spot flex render path: N cards for the SAME
              // destination, one per candidate month window. Each card
              // gets per-window depart/return and a "Month YYYY" badge
              // (no "Best in" prefix — every card IS a candidate, the
              // sort order is the "best" signal).
              singleSpotCardsToRender.map((opt, i) => {
                const hit = origin
                  ? cheapestDealPrice({
                      origin,
                      primaryAirport: singleSpotForFlex.nearestAirport,
                      spots: [singleSpotForFlex],
                      depart: opt.departISO,
                      returnDate: opt.returnISO,
                      maxStops,
                      cardPrices,
                    })
                  : null;
                const injected = hit ? hit.price : undefined;
                // Per-window ride pct: each card displays its OWN month's
                // climatology, not a global average. Same 10-hour daylight
                // denominator as climatologySpots / Wind by Month.
                const pct = climatologyRideablePct(opt.hoursPerDay);
                return (
                  <div
                    key={opt.departISO}
                    data-deal-rank={i + 1}
                    data-deal-id={opt.departISO}
                  >
                    <DestinationCard
                      ranked={filteredDestinations[0]}
                      tripDays={flexTripLen}
                      rank={i + 1}
                      sortMode={sortMode}
                      origin={origin}
                      depart={opt.departISO}
                      returnDate={opt.returnISO}
                      maxStops={maxStops}
                      injectedPrice={injected}
                      pricedAirport={hit?.airport}
                      inBatch={!!origin}
                      liveFarePending={!!origin && !refreshSettled}
                      liveFareSettled={refreshSettled}
                      ridePctOverride={pct}
                      minWindKts={rideableThreshold}
                      currency={currency}
                    />
                  </div>
                );
              })
            ) : (
              (() => {
                // Per-destination window: flex → this destination's own
                // best month; fixed → the global trip window. Used for
                // BOTH the routeKey lookup AND the card props — they
                // must match or the card silently mis-keys and the
                // injected price never resolves.
                const entries = cardsToRender.map((ranked) => {
                    const w = windowForDestination(ranked.destination.id);
                    const hit = origin
                      ? cheapestDealPrice({
                          origin,
                          primaryAirport: representativeAirport(ranked.destination),
                          spots: ranked.destination.spots,
                          depart: w.depart,
                          returnDate: w.returnDate,
                          maxStops,
                          cardPrices,
                          settled: pricesSettled,
                        })
                      : null;
                    return { ranked, w, hit };
                  });
                const windValuePeers = entries
                  .map(({ ranked }) =>
                    publishedWindValueByDestId.get(ranked.destination.id),
                  )
                  .filter((n): n is number => n != null && Number.isFinite(n));
                return entries.map(({ ranked, w, hit }, i) => {
                const injected = hit ? hit.price : undefined;
                const fareConfirmedUnavailable =
                  !!origin &&
                  hit != null &&
                  hit.price === null &&
                  cardPrices.has(hit.key);
                return (
                  <div
                    key={ranked.destination.id}
                    data-deal-rank={i + 1}
                    data-deal-id={ranked.destination.id}
                  >
                    <DestinationCard
                      ranked={ranked}
                      tripDays={isFlexMode ? flexTripLen : tripDays}
                      rank={i + 1}
                      sortMode={sortMode}
                      origin={origin}
                      depart={w.depart}
                      returnDate={w.returnDate}
                      maxStops={maxStops}
                      injectedPrice={injected}
                      pricedAirport={hit?.airport}
                      inBatch={!!origin}
                      liveFarePending={!!origin && livePendingDestIds.has(ranked.destination.id)}
                      liveNoFare={!!origin && liveNoFareDestIds.has(ranked.destination.id)}
                      liveFareUnreliable={!!origin && liveUnreliableDestIds.has(ranked.destination.id)}
                      liveFareRateLimited={!!origin && liveRateLimitedDestIds.has(ranked.destination.id)}
                      hiddenFareEstimateUsd={
                        origin ? liveHiddenFareEstimateUsd.get(ranked.destination.id) : undefined
                      }
                      liveFareSettled={liveSettledDestIds.has(ranked.destination.id)}
                      fareConfirmedUnavailable={fareConfirmedUnavailable}
                      riderThreshold={riderThreshold}
                      ridePctOverride={ridePctOf(ranked.best)}
                      minWindKts={rideableThreshold}
                      windValueOverride={publishedWindValueByDestId.get(ranked.destination.id)}
                      windValuePeers={windValuePeers}
                      currency={currency}
                    />
                  </div>
                );
                });
              })()
            )}
          </div>

          {/* Load more — in single-spot flex it walks more date windows;
              in regular mode it walks more destinations. Both branches
              read from the SAME visible-vs-total relationship so the
              button never shows "10 of 10" before disappearing. */}
          {(() => {
            if (showLoader || backgroundPricingActive) return null;
            // Count the searchable result pool for pagination, while the
            // caption reports only cards that have a confirmed fare.
            const total = isSingleSpotFlex
              ? sortedSingleSpotOptions.length
              : filteredDestinations.length;
            // Pre-fare wind pool — used so "no more wind" is not claimed when
            // price/duration filters shrank the visible list.
            const windPoolSize = isSingleSpotFlex
              ? sortedSingleSpotOptions.length
              : sortedDestinations.length;
            const shown = isSingleSpotFlex
              ? singleSpotCardsToRender.length
              : cardsToRender.length;
            const unitLabel = isSingleSpotFlex
              ? shown === 1 ? "date" : "dates"
              : shown === 1 ? "destination" : "destinations";
            // Fixed dates forecast the climatology top pool up front; the pool
            // expands past WIND_POOL_LIMIT (floor) toward WIND_POOL_MAX
            // (ceiling) as Load More raises visibleCount. The button stays
            // alive while there is both more filtered catalog AND room in the
            // pool to fetch it.
            const hasUnfetchedCandidates =
              !isSingleSpotFlex &&
              !isFlexMode &&
              liveCandidates.length < filteredSpots.length &&
              visibleIds.length < WIND_POOL_MAX;
            const hasMore = isSingleSpotFlex
              ? sortedSingleSpotOptions.length > visibleCount
              : filteredDestinations.length > pageLimit || hasUnfetchedCandidates;
            if (!hasMore) {
              if (shown === 0) return null;
              if (
                !showWindPriceFallback &&
                shouldShowWindExhausted({
                  shown,
                  poolSize: windPoolSize,
                  pageLimit,
                  hasMore: false,
                  showLoader: false,
                })
              ) {
                return (
                  <WindExhaustedCard shown={shown} unitLabel={unitLabel} />
                );
              }
              const endLabel = showWindPriceFallback
                ? `${shown} ${unitLabel} shown · prices unavailable`
                : `${shown} confirmed ${shown === 1 ? "fare" : "fares"} shown`;
              return (
                <div className="mt-10 flex items-center justify-center gap-2 border-t border-outline-variant/25 pt-6 text-xs text-on-surface-variant">
                  <span className="material-symbols-outlined text-base text-primary">check_circle</span>
                  {endLabel}
                </div>
              );
            }
            return (
              <div className="flex flex-col items-center gap-2 mt-8">
                <button
                  type="button"
                  onClick={() => {
                    const nextPage = visibleCount + PAGINATION_STRIDE;
                    // If the next page is larger than the results currently
                    // ranked, also advance beyond the present candidate pool
                    // so the click always discovers new worldwide spots
                    // instead of producing an empty/no-op page.
                    const next =
                      hasUnfetchedCandidates && nextPage > total
                        ? Math.max(
                            nextPage,
                            liveCandidates.length + PAGINATION_STRIDE,
                          )
                        : nextPage;
                    // Persist via URL n= + sessionStorage (scroll: false) so
                    // Load more never jumps to top and Back keeps the page size.
                    persistVisibleCount(next);
                  }}
                  className="px-8 py-3 rounded-xl bg-primary/10 border-2 border-primary text-primary font-bold text-[11px] tracking-widest uppercase hover:bg-primary/20 transition-colors flex items-center gap-2"
                >
                  <span className="material-symbols-outlined text-base">expand_more</span>
                  Load more
                </button>
                <span className="text-[10px] uppercase tracking-widest text-outline">
                  {shown} {unitLabel} shown
                  {!hasUnfetchedCandidates ? ` of ${total}` : " · more available"}
                </span>
              </div>
            );
          })()}

          {/* Beyond-horizon empty state — only fires when climatology has no
              data either (spots without meanWindKtsByMonth, e.g. recent
              Notion additions that haven't been climatology-enriched). The
              banner above the list handles the normal beyond-horizon case. */}
          {!loading &&
            beyondHorizonInfo.beyond &&
            !usingClimatology &&
            // No live fetch happens past the horizon, so forecastUnavailable
            // stays false there — an empty climatology list must land here
            // too, not on the generic "No wind data" message below.
            (forecastUnavailable || activeSpots.length === 0) && (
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

          {!loading && forecastUnavailable && !beyondHorizonInfo.beyond && !usingClimatology && (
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

          {!loading && !forecastUnavailable && !beyondHorizonInfo.beyond && activeSpots.length === 0 && (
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

          {!loading &&
            !!origin &&
            filteredDestinations.length > 0 &&
            cardsToRender.length === 0 &&
            (priceSearchExhausted ||
              (refreshSettled && hiddenNoFareDestIds.size > 0)) && (
              <div className="text-center py-20">
                <span className="material-symbols-outlined text-5xl text-outline mb-4 block">
                  flight
                </span>
                <p className="text-on-surface-variant text-lg mb-2">
                  No confirmed fares found for these dates.
                </p>
                <p className="text-sm text-outline">
                  Try a different date window, departure airport, or broader
                  flight filters.
                </p>
              </div>
            )}
        </div>

        {activeBanner && (
          <div className="mt-8 md:mt-12">
            <AdBannerStrip banner={activeBanner} />
          </div>
        )}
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
