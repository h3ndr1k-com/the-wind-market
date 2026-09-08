"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { FlightPrice } from "@/types";
import { useCurrency } from "@/hooks/useCurrency";
import { clientRouteKey, type RouteKeyParts } from "@/lib/route-key";
import { mapPriceResponse } from "@/lib/flight-price-response";
import { agentDebugLog } from "@/lib/agent-debug-log";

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

const spaPriceCache = new Map<string, FlightPrice | null>();
const refreshedSearches = new Set<string>();

function spaCacheKey(r: PriceRoute, currency: string, maxStops?: number | null): string {
  return clientRouteKey({ ...r, currency: r.currency ?? currency, maxStops });
}

export function shouldPersistSpaPrice(value: FlightPrice | null): value is FlightPrice {
  return value !== null;
}

// Kept as a pure exported helper because other search surfaces and its tests
// use the priority contract. Deals itself now admits only its fixed ten.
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

interface UseFlightPricesBatchResult {
  prices: Map<string, FlightPrice | null>;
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
): UseFlightPricesBatchResult {
  // Kept for caller compatibility while cache reads and live refreshes are
  // separated. Passing zero makes that intent explicit at the Deals call site.
  void maxLiveFallbacks;
  const { currency: resolvedCurrency } = useCurrency();
  const [prices, setPrices] = useState<Map<string, FlightPrice | null>>(() => new Map());
  const [loading, setLoading] = useState(false);
  const [settledSig, setSettledSig] = useState<string | null>(null);
  const pricesRef = useRef(prices);

  const sig = useMemo(
    () =>
      `${maxStops ?? ""}#` +
      routes
        .map(
          (r) =>
            `${r.origin}|${r.destination}|${r.depart}|${r.returnDate ?? ""}|${r.adults ?? 1}|${r.currency ?? resolvedCurrency}|${r.livePriority ?? ""}`,
        )
        .join(","),
    [routes, maxStops, resolvedCurrency],
  );

  useEffect(() => {
    const controller = new AbortController();
    const cacheSeed = new Map<string, FlightPrice | null>();
    for (const r of routes) {
      const cached = spaPriceCache.get(spaCacheKey(r, resolvedCurrency, maxStops));
      if (cached !== undefined) {
        cacheSeed.set(routeKey({ ...r, maxStops }), cached);
      }
    }
    pricesRef.current = cacheSeed;
    setPrices(new Map(cacheSeed));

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
            currency: resolvedCurrency,
            ...(maxStops != null ? { maxStops } : {}),
          }),
          signal: controller.signal,
        });
        if (!response.ok) throw new Error(`cache batch ${response.status}`);
        const json = (await response.json()) as {
          prices: Record<string, FlightPrice | null>;
        };
        if (!active) return;
        const next = new Map<string, FlightPrice | null>();
        for (const r of routes) {
          const key = routeKey({ ...r, maxStops });
          const value = json.prices[key] ?? null;
          next.set(key, value);
          spaPriceCache.set(spaCacheKey(r, resolvedCurrency, maxStops), value);
        }
        pricesRef.current = next;
        setPrices(new Map(next));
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
    deepLinks: new Map(),
    loading,
    settled: settledSig === sig,
  };
}

export interface UseFlightPricesRefreshResult {
  updates: Map<string, FlightPrice>;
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
): UseFlightPricesRefreshResult {
  const { currency: resolvedCurrency } = useCurrency();
  const [updates, setUpdates] = useState<Map<string, FlightPrice>>(new Map());
  const [settledSig, setSettledSig] = useState<string | null>(null);
  const updatesRef = useRef(updates);
  const sig = useMemo(
    () =>
      `${maxStops ?? ""}#` +
      routes
        .map(
          (r) =>
            `${r.origin}|${r.destination}|${r.depart}|${r.returnDate ?? ""}|${r.adults ?? 1}|${r.currency ?? resolvedCurrency}`,
        )
        .join(","),
    [routes, maxStops, resolvedCurrency],
  );

  useEffect(() => {
    const controller = new AbortController();
    let active = true;

    // #region agent log
    agentDebugLog({
      hypothesisId: "H2",
      location: "useFlightPricesBatch.ts:refresh-effect",
      message: "refresh effect start",
      data: {
        routeCount: routes.length,
        sigHash: `${sig.length}:${sig.slice(0, 80)}`,
        alreadyRefreshed: refreshedSearches.has(sig),
        sampleRoutes: routes.slice(0, 3).map((r) => ({
          o: r.origin,
          d: r.destination,
          dep: r.depart,
          ret: r.returnDate ?? null,
          spot: r.spot ?? null,
        })),
      },
    });
    // #endregion

    // Transient empty selection (fixedSelectionReady gaps) must NOT wipe
    // partial live updates — that cleared chips 2–3 deep and restarted the
    // abort storm. Only clear when starting a real non-empty refresh pass.
    if (routes.length === 0) {
      setSettledSig(sig);
      return () => {
        active = false;
        controller.abort();
      };
    }

    updatesRef.current = new Map();
    setUpdates(new Map());

    // Same search already completed this SPA session — do not re-block the
    // page, and do not re-burn provider quota. Settlement is immediate.
    if (refreshedSearches.has(sig)) {
      // #region agent log
      agentDebugLog({
        hypothesisId: "H5",
        location: "useFlightPricesBatch.ts:refresh-skip",
        message: "skip refresh — sig already in refreshedSearches",
        data: { sigHash: `${sig.length}:${sig.slice(0, 80)}`, routeCount: routes.length },
      });
      // #endregion
      setSettledSig(sig);
      return () => controller.abort();
    }

    setSettledSig(null);
    const searchId = `refresh-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
    let cursor = 0;
    let hitCount = 0;
    let missCount = 0;
    let rateLimitedCount = 0;
    const worker = async () => {
      while (active && cursor < routes.length) {
        const r = routes[cursor++];
        const startedAt = performance.now();
        const key = routeKey({ ...r, maxStops });
        try {
          const url = new URL("/api/flights/price", window.location.origin);
          url.searchParams.set("origin", r.origin.toUpperCase());
          url.searchParams.set("destination", r.destination.toUpperCase());
          url.searchParams.set("depart", r.depart);
          if (r.returnDate) url.searchParams.set("return", r.returnDate);
          url.searchParams.set("adults", String(r.adults ?? 1));
          url.searchParams.set("currency", r.currency ?? resolvedCurrency);
          url.searchParams.set("fast", "1");
          if (maxStops != null) url.searchParams.set("max_stops", String(maxStops));
          const response = await fetch(url.toString(), {
            signal: controller.signal,
          });
          const json = await response.json();
          const liveResult =
            response.ok && json.amount != null
              ? "price"
              : (json.reason ?? `http_${response.status}`);
          if (liveResult === "rate_limited" || response.status === 429) rateLimitedCount += 1;
          if (response.ok && json.amount != null) hitCount += 1;
          else missCount += 1;
          // #region agent log
          agentDebugLog({
            hypothesisId: "H1",
            location: "useFlightPricesBatch.ts:refresh-worker",
            message: "refresh route result",
            data: {
              searchId,
              key,
              spot: r.spot ?? r.destination,
              rank: r.candidateRank ?? null,
              status: response.status,
              amount: json.amount ?? null,
              reason: json.reason ?? null,
              liveResult,
              liveRequestMs: Math.round(performance.now() - startedAt),
              active,
            },
          });
          // #endregion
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
          if (!active || !response.ok || json.amount == null) continue;
          const refreshed: FlightPrice = {
            ...mapPriceResponse(json, !!r.returnDate),
            priceCheckedAt: json.cachedAt ?? new Date().toISOString(),
          };
          const next = new Map(updatesRef.current);
          next.set(key, refreshed);
          updatesRef.current = next;
          spaPriceCache.set(
            spaCacheKey(r, resolvedCurrency, maxStops),
            refreshed,
          );
          setUpdates(new Map(next));
        } catch (err) {
          missCount += 1;
          // #region agent log
          agentDebugLog({
            hypothesisId: "H2",
            location: "useFlightPricesBatch.ts:refresh-catch",
            message: "refresh route aborted/error",
            data: {
              searchId,
              key,
              spot: r.spot ?? r.destination,
              aborted: !active || (err instanceof DOMException && err.name === "AbortError"),
              errName: err instanceof Error ? err.name : "unknown",
            },
          });
          // #endregion
          // Keep the cached discovery fare; still counts as attempted.
        }
      }
    };
    void Promise.all(
      Array.from({ length: Math.min(2, routes.length) }, worker),
    ).then(() => {
      // #region agent log
      agentDebugLog({
        hypothesisId: "H5",
        location: "useFlightPricesBatch.ts:refresh-complete",
        message: active ? "refresh pass complete — marking sig" : "refresh pass aborted — NOT marking sig",
        data: {
          searchId,
          active,
          hitCount,
          missCount,
          rateLimitedCount,
          updateSize: updatesRef.current.size,
          routeCount: routes.length,
          sigHash: `${sig.length}:${sig.slice(0, 80)}`,
          willMarkRefreshed: active,
        },
      });
      // #endregion
      if (!active) return;
      // Only mark the SPA "already refreshed" set after a COMPLETE pass.
      // Adding earlier made aborted mid-flight searches skip forever and
      // left the reveal gate hanging on a cold reopen of the same sig.
      refreshedSearches.add(sig);
      setSettledSig(sig);
    });
    return () => {
      // #region agent log
      agentDebugLog({
        hypothesisId: "H2",
        location: "useFlightPricesBatch.ts:refresh-cleanup",
        message: "refresh effect cleanup — aborting workers",
        data: {
          searchId,
          sigHash: `${sig.length}:${sig.slice(0, 80)}`,
          hitsSoFar: hitCount,
          missesSoFar: missCount,
          updateSize: updatesRef.current.size,
        },
      });
      // #endregion
      active = false;
      controller.abort();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sig]);

  return {
    updates,
    settled: settledSig === sig,
  };
}
