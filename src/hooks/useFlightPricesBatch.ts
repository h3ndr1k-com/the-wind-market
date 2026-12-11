"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { FlightPrice } from "@/types";
import { useCurrency } from "@/hooks/useCurrency";
import { clientRouteKey, type RouteKeyParts } from "@/lib/route-key";
import { classifyPriceOutcome, mapPriceResponse } from "@/lib/flight-price-response";

export interface PriceRoute {
  origin: string;
  destination: string;
  depart: string;
  returnDate?: string | null;
  adults?: number;
  currency?: string;
  maxStops?: number | null;
  livePriority?: number;
  spot?: string;
  candidateRank?: number;
}

export function routeKey(r: RouteKeyParts): string {
  return clientRouteKey(r);
}

const EMPTY_ESTIMATES: ReadonlyMap<string, number> = new Map();
const spaPriceCache = new Map<string, FlightPrice | null>();
const spaNoFlight = new Set<string>();
const refreshedSearches = new Set<string>();
/** Searches whose last pass ended with routes still throttled (by sig). */
const throttledSearches = new Map<string, ThrottledSearch>();
const EMPTY_REFRESH_UPDATES = new Map<string, FlightPrice>();
const EMPTY_KEYS: ReadonlySet<string> = new Set<string>();
// Live-refresh results are published at most this often (see flush below).
const REFRESH_FLUSH_MS = 80;
/** Cached fares older than this are re-quoted by the live refresh. */
export const REFRESH_MAX_AGE_MIN = 180;

function spaCacheKey(r: PriceRoute, currency: string, maxStops?: number | null): string {
  return clientRouteKey({ ...r, currency: r.currency ?? currency, maxStops });
}

export function shouldPersistSpaPrice(value: FlightPrice | null): value is FlightPrice {
  return value !== null;
}

// Kept as a pure exported helper because other search surfaces and its tests
// use the priority contract. Deals itself now admits only its fixed ten.
/** Wait before retrying rate-limited routes: server caches `rate_limited` 45 s. */
export const LIVE_RETRY_DELAY_MS = 46_000;

/** Live results worth one delayed retry (provider throttling, not config). */
export function isRetryableLiveResult(liveResult: string): boolean {
  return liveResult === "rate_limited" || liveResult === "api_error" || liveResult === "http_429";
}

/** Revisits of a still-throttled search that may re-quote its throttled routes. */
export const MAX_THROTTLED_REVISITS = 2;

export interface ThrottledSearch {
  /** When the pass that left these routes throttled ended (ms epoch). */
  at: number;
  keys: ReadonlySet<string>;
  /** Re-quote revisits already spent on this search. */
  revisits: number;
}

export type ThrottledRevisitPlan =
  /** No throttled leftovers: normal pass. */
  | { kind: "fresh" }
  /** Inside the server's rate-limit window: show busy, settle, no fetch. */
  | { kind: "cooldown"; keys: string[] }
  /** Re-quote only the still-throttled routes, once each. */
  | { kind: "retry"; keys: string[] }
  /** Revisit budget spent: settle without fetching or a busy label. */
  | { kind: "exhausted" };

/**
 * What a revisit of a search (same sig) does when its last pass ended with
 * throttled routes. Re-running the whole list re-spent Duffel quota on stale
 * and api_error routes and fired straight back into the throttle.
 */
export function planThrottledRevisit(
  entry: ThrottledSearch | undefined,
  now: number,
  wanted: ReadonlySet<string>,
): ThrottledRevisitPlan {
  if (!entry) return { kind: "fresh" };
  const keys = [...entry.keys].filter((k) => wanted.has(k));
  if (keys.length === 0) return { kind: "exhausted" };
  // Budget first: inside the window a spent budget would still say "try again
  // shortly" although no re-quote will ever run.
  if (entry.revisits >= MAX_THROTTLED_REVISITS) return { kind: "exhausted" };
  if (now - entry.at < LIVE_RETRY_DELAY_MS) return { kind: "cooldown", keys };
  return { kind: "retry", keys };
}

/**
 * Live results that mean "throttled, ask again later" — the card may say fares
 * are busy. `api_error` is retried once but excluded: some routes fail with it
 * on every request (unsupported airports), so "try again shortly" would lie.
 */
export function isThrottledLiveResult(liveResult: string): boolean {
  return liveResult === "rate_limited" || liveResult === "http_429";
}

export function splitLiveFallbacks<T extends { livePriority?: number }>(
  routes: T[],
  maxLiveFallbacks: number,
): { live: T[]; deferred: T[] } {
  const prioritized = [...routes].sort(
    (a, b) =>
      (a.livePriority ?? Number.MAX_SAFE_INTEGER) -
      (b.livePriority ?? Number.MAX_SAFE_INTEGER),
  );
  const budget = Number.isFinite(maxLiveFallbacks)
    ? Math.max(0, Math.floor(maxLiveFallbacks))
    : prioritized.length;
  return {
    live: prioritized.filter((r, index) =>
      r.livePriority != null ? r.livePriority < budget : index < budget,
    ),
    deferred: prioritized.filter((r, index) =>
      r.livePriority != null ? r.livePriority >= budget : index >= budget,
    ),
  };
}

/**
 * Quiet refresh order: cache misses (still EST. on the card) before routes
 * that already show a discovery fare. Tie-break by livePriority. Does not
 * raise Duffel concurrency — only reorders the existing worker queue.
 */
export function prioritizeCacheMissesForRefresh<
  T extends { livePriority?: number },
>(routes: T[], hasCachedFare: (route: T) => boolean): T[] {
  return [...routes].sort((a, b) => {
    const aHit = hasCachedFare(a) ? 1 : 0;
    const bHit = hasCachedFare(b) ? 1 : 0;
    if (aHit !== bHit) return aHit - bHit;
    return (a.livePriority ?? 0) - (b.livePriority ?? 0);
  });
}

interface UseFlightPricesBatchResult {
  prices: Map<string, FlightPrice | null>;
  // Route keys whose exact dates were last quoted with no bookable fare.
  noFlight: ReadonlySet<string>;
  deepLinks: Map<string, string | null>;
  // Only the single cache read counts as loading. Provider refresh is quiet.
  loading: boolean;
  settled: boolean;
}

/**
 * Discovery half of two-speed Deals pricing: one cache-only batch read.
 * Card membership never depends on a live API. Reveal does not wait on the
 * refresh pass — DestinationCard shows a labeled estimate until a real fare
 * lands. useFlightPricesRefresh quietly confirms the visible page.
 */
export function useFlightPricesBatch(
  routes: PriceRoute[],
  maxStops?: number | null,
  maxLiveFallbacks: number = Number.POSITIVE_INFINITY,
  displayCurrency?: string,
): UseFlightPricesBatchResult {
  // Kept for caller compatibility while cache reads and live refreshes are
  // separated. Passing zero makes that intent explicit at the Deals call site.
  void maxLiveFallbacks;
  // Prefer an explicit deals override; else Auto follows the trip origin
  // (BER→EUR) rather than a stale home/locale default.
  const tripOrigin = routes[0]?.origin ?? null;
  const { currency: resolvedCurrency } = useCurrency(tripOrigin);
  const effectiveCurrency = displayCurrency ?? resolvedCurrency;
  const [prices, setPrices] = useState<Map<string, FlightPrice | null>>(() => new Map());
  const [noFlight, setNoFlight] = useState<ReadonlySet<string>>(EMPTY_KEYS);
  const [loading, setLoading] = useState(false);
  const [settledSig, setSettledSig] = useState<string | null>(null);
  const pricesRef = useRef(prices);

  const sig = useMemo(
    () =>
      `${maxStops ?? ""}#` +
      routes
        .map(
          (r) =>
            `${r.origin}|${r.destination}|${r.depart}|${r.returnDate ?? ""}|${r.adults ?? 1}|${r.currency ?? effectiveCurrency}|${r.livePriority ?? ""}`,
        )
        .join(","),
    [routes, maxStops, effectiveCurrency],
  );

  useEffect(() => {
    const controller = new AbortController();
    const cacheSeed = new Map<string, FlightPrice | null>();
    const noFlightSeed = new Set<string>();
    for (const r of routes) {
      const spaKey = spaCacheKey(r, effectiveCurrency, maxStops);
      const cached = spaPriceCache.get(spaKey);
      if (cached !== undefined) {
        cacheSeed.set(routeKey({ ...r, maxStops }), cached);
      }
      if (spaNoFlight.has(spaKey)) noFlightSeed.add(routeKey({ ...r, maxStops }));
    }
    pricesRef.current = cacheSeed;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- seed from the SPA price cache / settle an empty pass for the new route signature before any fetch.
    setPrices(new Map(cacheSeed));
    setNoFlight(noFlightSeed.size > 0 ? noFlightSeed : EMPTY_KEYS);

    if (routes.length === 0) {
      setLoading(false);
      setSettledSig(sig);
      return () => controller.abort();
    }

    let active = true;
    setLoading(cacheSeed.size < routes.length);

    (async () => {
      const searchId = `deals-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
      try {
        const response = await fetch("/api/flights/prices/batch", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            searchId,
            routes: routes.map((r, index) => ({
              origin: r.origin.toUpperCase(),
              destination: r.destination.toUpperCase(),
              depart: r.depart,
              returnDate: r.returnDate ?? undefined,
              adults: r.adults ?? 1,
              spot: r.spot,
              candidateRank: r.candidateRank ?? index + 1,
            })),
            currency: effectiveCurrency,
            ...(maxStops != null ? { maxStops } : {}),
          }),
          signal: controller.signal,
        });
        if (!response.ok) throw new Error(`cache batch ${response.status}`);
        const json = (await response.json()) as {
          prices: Record<string, FlightPrice | null>;
          noFlight?: string[];
        };
        if (!active) return;
        const serverNoFlight = new Set(json.noFlight ?? []);
        const next = new Map<string, FlightPrice | null>();
        const nextNoFlight = new Set<string>();
        for (const r of routes) {
          const key = routeKey({ ...r, maxStops });
          const spaKey = spaCacheKey(r, effectiveCurrency, maxStops);
          const value = json.prices[key] ?? null;
          next.set(key, value);
          spaPriceCache.set(spaKey, value);
          if (serverNoFlight.has(key) || (value == null && spaNoFlight.has(spaKey))) {
            nextNoFlight.add(key);
            spaNoFlight.add(spaKey);
          }
        }
        pricesRef.current = next;
        setPrices(new Map(next));
        setNoFlight(nextNoFlight.size > 0 ? nextNoFlight : EMPTY_KEYS);
      } catch {
        // Keep any in-memory fares. A cache outage must not erase cards.
      } finally {
        if (active) {
          setLoading(false);
          setSettledSig(sig);
        }
      }

    })();

    return () => {
      active = false;
      controller.abort();
    };
    // `sig` is the stable, complete serialization of the route/currency/stops
    // inputs. Depending on the routes array identity would restart the same
    // cache read on every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sig]);

  return {
    prices,
    noFlight,
    deepLinks: new Map(),
    loading,
    settled: settledSig === sig,
  };
}

export interface UseFlightPricesRefreshResult {
  updates: Map<string, FlightPrice>;
  // Re-quoted with no bookable fare (hide) or only an outlier fare (show the
  // labelled estimate). Either way the cached discovery fare is withdrawn.
  noFlight: ReadonlySet<string>;
  unreliable: ReadonlySet<string>;
  /** Still throttled (429 / rate_limited) after the delayed retry: not "no flights". */
  rateLimited: ReadonlySet<string>;
  /** Route-typical estimate (USD, whole party) for each hidden outlier fare. */
  unreliableEstimateUsd: ReadonlyMap<string, number>;
  /** True once every selected route has been attempted (hit or miss). */
  settled: boolean;
}

/**
 * Live-price the already-frozen cards. Successful responses replace card
 * content; failures produce no map entry, so any cached discovery fare and
 * its checked timestamp remain untouched. `settled` flips after every route
 * has been attempted (progress metrics); /deals does not hold first paint
 * on this pass.
 */
export function useFlightPricesRefresh(
  routes: PriceRoute[],
  maxStops?: number | null,
  displayCurrency?: string,
): UseFlightPricesRefreshResult {
  const tripOrigin = routes[0]?.origin ?? null;
  const { currency: resolvedCurrency } = useCurrency(tripOrigin);
  const effectiveCurrency = displayCurrency ?? resolvedCurrency;
  const [updates, setUpdates] = useState<Map<string, FlightPrice>>(new Map());
  const [noFlight, setNoFlight] = useState<ReadonlySet<string>>(EMPTY_KEYS);
  const [unreliable, setUnreliable] = useState<ReadonlySet<string>>(EMPTY_KEYS);
  const [rateLimited, setRateLimited] = useState<ReadonlySet<string>>(EMPTY_KEYS);
  const [unreliableEstimateUsd, setUnreliableEstimateUsd] =
    useState<ReadonlyMap<string, number>>(EMPTY_ESTIMATES);
  const [settledSig, setSettledSig] = useState<string | null>(null);
  const updatesRef = useRef(updates);
  const withdrawnRef = useRef({
    noFlight: new Set<string>(),
    unreliable: new Set<string>(),
    rateLimited: new Set<string>(),
    estimates: new Map<string, number>(),
  });
  // Results stay valid for as long as the fare scope (stops cap + display
  // currency) is unchanged — NOT per route list. Load more grows the list,
  // and dropping the already-refreshed fares of the cards on screen made
  // them fall back to their cached fare, re-sort, then re-sort again as the
  // re-quotes landed (the list reshuffled under the reader).
  const scope = `${maxStops ?? ""}#${effectiveCurrency}`;
  const [updatesScope, setUpdatesScope] = useState<string | null>(null);
  const sig = useMemo(
    () =>
      `${maxStops ?? ""}#` +
      routes
        .map(
          (r) =>
            `${r.origin}|${r.destination}|${r.depart}|${r.returnDate ?? ""}|${r.adults ?? 1}|${r.currency ?? effectiveCurrency}`,
        )
        .join(","),
    [routes, maxStops, effectiveCurrency],
  );

  useEffect(() => {
    const controller = new AbortController();
    let active = true;

    // Transient empty selection (fixedSelectionReady gaps) must NOT wipe
    // partial live updates — that cleared chips 2–3 deep and restarted the
    // abort storm. Only clear when starting a real non-empty refresh pass.
    if (routes.length === 0) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- seed from the SPA price cache / settle an empty pass for the new route signature before any fetch.
      setSettledSig(sig);
      return () => {
        active = false;
        controller.abort();
      };
    }

    // Keep results for routes that are still requested under the same fare
    // scope; drop everything else (other dates, currency or stops cap).
    const wanted = new Set(routes.map((r) => routeKey({ ...r, maxStops })));
    const sameScope = updatesScope === scope;
    const kept = new Map<string, FlightPrice>();
    const withdrawn = {
      noFlight: new Set<string>(),
      unreliable: new Set<string>(),
      rateLimited: new Set<string>(),
      estimates: new Map<string, number>(),
    };
    if (sameScope) {
      for (const [key, price] of updatesRef.current) {
        if (wanted.has(key)) kept.set(key, price);
      }
      for (const key of withdrawnRef.current.noFlight) {
        if (wanted.has(key)) withdrawn.noFlight.add(key);
      }
      for (const key of withdrawnRef.current.unreliable) {
        if (wanted.has(key)) withdrawn.unreliable.add(key);
      }
      for (const key of withdrawnRef.current.rateLimited) {
        if (wanted.has(key)) withdrawn.rateLimited.add(key);
      }
      for (const [key, usd] of withdrawnRef.current.estimates) {
        if (wanted.has(key)) withdrawn.estimates.set(key, usd);
      }
    }
    const throttledEntry = throttledSearches.get(sig);
    const revisit = planThrottledRevisit(throttledEntry, Date.now(), wanted);
    if (revisit.kind === "cooldown") {
      // Survives a remount (withdrawnRef does not): the card keeps "Fares busy".
      for (const key of revisit.keys) withdrawn.rateLimited.add(key);
    }
    if (revisit.kind === "exhausted" && throttledEntry) {
      // No more re-quotes: "try again shortly" would be a false promise. The
      // same-scope carry-over above must not keep it (a remount wouldn't).
      for (const key of throttledEntry.keys) withdrawn.rateLimited.delete(key);
    }
    withdrawnRef.current = withdrawn;
    setUpdatesScope(scope);
    updatesRef.current = kept;
    setUpdates(kept);
    setNoFlight(withdrawn.noFlight.size > 0 ? new Set(withdrawn.noFlight) : EMPTY_KEYS);
    setUnreliable(
      withdrawn.unreliable.size > 0 ? new Set(withdrawn.unreliable) : EMPTY_KEYS,
    );
    setRateLimited(
      withdrawn.rateLimited.size > 0 ? new Set(withdrawn.rateLimited) : EMPTY_KEYS,
    );
    setUnreliableEstimateUsd(
      withdrawn.estimates.size > 0 ? new Map(withdrawn.estimates) : EMPTY_ESTIMATES,
    );

    // Same search already completed this SPA session — do not re-block the
    // page, and do not re-burn provider quota. Settlement is immediate.
    if (revisit.kind === "cooldown") {
      setSettledSig(sig);
      return () => controller.abort();
    }
    if (revisit.kind === "exhausted") {
      throttledSearches.delete(sig);
      refreshedSearches.add(sig);
    }
    if (refreshedSearches.has(sig)) {
      setSettledSig(sig);
      return () => controller.abort();
    }

    setSettledSig(null);
    const searchId = `refresh-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
    // Fairness without raising Duffel concurrency: hydrate cache-miss cards
    // (still showing EST.) before reconfirming routes that already have a
    // discovery fare. Keeps concurrency at 2.
    // A fare cached for other dates still shows "est.", so it counts as a
    // miss here and is re-quoted ahead of exact-date reconfirmations.
    const refreshOrder = prioritizeCacheMissesForRefresh(routes, (r) => {
      const cached = spaPriceCache.get(spaCacheKey(r, effectiveCurrency, maxStops));
      return cached != null && cached.datesApproximate !== true;
    });
    // Publish results in batches. One state update per fare made every
    // result its own render cascade through /deals (fare map → ranking →
    // price routes); when responses arrive back to back (warm cache) the
    // cascades stacked up past React's nested-update limit and threw
    // "Maximum update depth exceeded".
    let flushTimer: number | null = null;
    const flush = () => {
      if (flushTimer != null) {
        window.clearTimeout(flushTimer);
        flushTimer = null;
      }
      if (!active) return;
      setUpdates(new Map(updatesRef.current));
      setNoFlight(withdrawn.noFlight.size > 0 ? new Set(withdrawn.noFlight) : EMPTY_KEYS);
      setUnreliable(
        withdrawn.unreliable.size > 0 ? new Set(withdrawn.unreliable) : EMPTY_KEYS,
      );
      setRateLimited(
        withdrawn.rateLimited.size > 0 ? new Set(withdrawn.rateLimited) : EMPTY_KEYS,
      );
      setUnreliableEstimateUsd(
        withdrawn.estimates.size > 0 ? new Map(withdrawn.estimates) : EMPTY_ESTIMATES,
      );
    };
    const scheduleFlush = () => {
      if (flushTimer == null) flushTimer = window.setTimeout(flush, REFRESH_FLUSH_MS);
    };
    // Duffel throttles the free tier (~10–15 searches/min). A route that came
    // back rate-limited gets ONE more try after the server's 45 s
    // rate-limit marker expires, instead of silently staying an estimate.
    const retryQueue: typeof refreshOrder = [];
    // A revisit re-quotes only the routes still throttled, once each (no
    // in-pass retry): the rest of the search is already settled.
    const revisitKeys = revisit.kind === "retry" ? new Set(revisit.keys) : null;
    if (revisit.kind === "retry" && throttledEntry) {
      // Spend the revisit when its requests start, not when the pass ends: an
      // aborted retry (navigate away mid-flight) already reached Duffel, and
      // must not let away/back re-quote past the cap or skip the cooldown.
      throttledSearches.set(sig, {
        ...throttledEntry,
        at: Date.now(),
        revisits: throttledEntry.revisits + 1,
      });
    }
    let queue = revisitKeys
      ? refreshOrder.filter((r) => revisitKeys.has(routeKey({ ...r, maxStops })))
      : refreshOrder;
    let isRetryPass = revisitKeys != null;
    // Routes still throttled after their retry keep this search out of
    // refreshedSearches, so a later revisit can re-quote them (see
    // planThrottledRevisit) instead of showing a stale "Fares busy".
    const endedThrottledKeys = new Set<string>();
    let cursor = 0;
    const worker = async () => {
      while (active && cursor < queue.length) {
        const r = queue[cursor++];
        const startedAt = performance.now();
        const key = routeKey({ ...r, maxStops });
        try {
          const url = new URL("/api/flights/price", window.location.origin);
          url.searchParams.set("origin", r.origin.toUpperCase());
          url.searchParams.set("destination", r.destination.toUpperCase());
          url.searchParams.set("depart", r.depart);
          if (r.returnDate) url.searchParams.set("return", r.returnDate);
          url.searchParams.set("adults", String(r.adults ?? 1));
          url.searchParams.set("currency", r.currency ?? effectiveCurrency);
          url.searchParams.set("fast", "1");
          // Re-quote fares cached more than 3 h ago, so the card is close to
          // what Check flight (which re-quotes anything older than ~1 h) shows.
          url.searchParams.set("max_age_min", String(REFRESH_MAX_AGE_MIN));
          if (maxStops != null) url.searchParams.set("max_stops", String(maxStops));
          const response = await fetch(url.toString(), {
            signal: controller.signal,
          });
          const json = await response.json();
          const liveResult =
            response.ok && json.amount != null
              ? "price"
              : (json.reason ?? `http_${response.status}`);
          console.log(JSON.stringify({
            event: "deal_candidate_refresh",
            searchId,
            spot: r.spot ?? r.destination,
            candidateRank:
              r.candidateRank ??
              (r.livePriority != null ? r.livePriority + 1 : null),
            cacheKey: `${r.origin}→${r.destination}→${r.depart.slice(0, 7)}`,
            cacheHit: true,
            cacheAgeMinutes: null,
            liveRequestStarted: true,
            liveRequestMs: Math.round(performance.now() - startedAt),
            liveResult,
            dropReason: null,
          }));
          if (!active) continue;
          const outcome = classifyPriceOutcome(response.ok, json);
          if (
            outcome === "unknown" &&
            !isRetryPass &&
            isRetryableLiveResult(liveResult)
          ) {
            retryQueue.push(r);
            continue;
          }
          if (outcome === "unknown" && isThrottledLiveResult(liveResult)) {
            endedThrottledKeys.add(key);
            withdrawn.rateLimited.add(key);
            scheduleFlush();
            continue;
          }
          withdrawn.rateLimited.delete(key);
          if (outcome === "no_flight" || outcome === "unreliable") {
            const spaKey = spaCacheKey(r, effectiveCurrency, maxStops);
            spaPriceCache.set(spaKey, null);
            // The newest verdict wins over a fare kept from an earlier pass.
            if (updatesRef.current.has(key)) {
              const pruned = new Map(updatesRef.current);
              pruned.delete(key);
              updatesRef.current = pruned;
            }
            if (outcome === "no_flight") {
              spaNoFlight.add(spaKey);
              withdrawn.unreliable.delete(key);
              withdrawn.estimates.delete(key);
              withdrawn.noFlight.add(key);
            } else {
              withdrawn.noFlight.delete(key);
              withdrawn.unreliable.add(key);
              const est = Number(json.estimateUsd);
              if (Number.isFinite(est) && est > 0) withdrawn.estimates.set(key, est);
              else withdrawn.estimates.delete(key);
            }
            scheduleFlush();
            continue;
          }
          if (outcome !== "price") continue;
          withdrawn.noFlight.delete(key);
          withdrawn.unreliable.delete(key);
          withdrawn.estimates.delete(key);
          spaNoFlight.delete(spaCacheKey(r, effectiveCurrency, maxStops));
          const refreshed: FlightPrice = {
            ...mapPriceResponse(json, !!r.returnDate),
            priceCheckedAt: json.cachedAt ?? new Date().toISOString(),
          };
          const next = new Map(updatesRef.current);
          next.set(key, refreshed);
          updatesRef.current = next;
          spaPriceCache.set(
            spaCacheKey(r, effectiveCurrency, maxStops),
            refreshed,
          );
          scheduleFlush();
        } catch {
          // Keep the cached discovery fare; still counts as attempted.
        }
      }
    };
    const runPass = () =>
      Promise.all(Array.from({ length: Math.min(2, queue.length) }, worker));
    void runPass()
      .then(async () => {
        if (!active || retryQueue.length === 0) return;
        flush();
        await new Promise<void>((resolve) => {
          const t = window.setTimeout(resolve, LIVE_RETRY_DELAY_MS);
          controller.signal.addEventListener("abort", () => {
            window.clearTimeout(t);
            resolve();
          });
        });
        if (!active) return;
        queue = retryQueue;
        isRetryPass = true;
        cursor = 0;
        await runPass();
      })
      .then(() => {
      if (!active) return;
      flush();
      // Only mark the SPA "already refreshed" set after a COMPLETE pass.
      // Adding earlier made aborted mid-flight searches skip forever and
      // left the reveal gate hanging on a cold reopen of the same sig.
      if (endedThrottledKeys.size > 0) {
        throttledSearches.set(sig, {
          at: Date.now(),
          keys: endedThrottledKeys,
          // A retry pass already counted itself when it started.
          revisits:
            revisit.kind === "retry" ? (throttledSearches.get(sig)?.revisits ?? 0) : 0,
        });
      } else {
        throttledSearches.delete(sig);
        refreshedSearches.add(sig);
      }
      setSettledSig(sig);
    });
    return () => {
      active = false;
      if (flushTimer != null) window.clearTimeout(flushTimer);
      controller.abort();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sig]);

  return {
    updates: updatesScope === scope ? updates : EMPTY_REFRESH_UPDATES,
    noFlight: updatesScope === scope ? noFlight : EMPTY_KEYS,
    unreliable: updatesScope === scope ? unreliable : EMPTY_KEYS,
    rateLimited: updatesScope === scope ? rateLimited : EMPTY_KEYS,
    unreliableEstimateUsd:
      updatesScope === scope ? unreliableEstimateUsd : EMPTY_ESTIMATES,
    settled: settledSig === sig,
  };
}
