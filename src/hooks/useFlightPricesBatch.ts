"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { FlightPrice } from "@/types";
import { useCurrency } from "@/hooks/useCurrency";
import { clientRouteKey, type RouteKeyParts } from "@/lib/route-key";
import { mapPriceResponse } from "@/lib/flight-price-response";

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
 * Two-speed Deals pricing:
 * 1) one cache-only batch read; cards/list membership never depend on a live API
 * 2) one quiet refresh of the fixed set, max three concurrent, updating only
 *    successful fares in place. A failure preserves the cached fare + timestamp.
 */
export function useFlightPricesBatch(
  routes: PriceRoute[],
  maxStops?: number | null,
  maxLiveFallbacks: number = Number.POSITIVE_INFINITY,
): UseFlightPricesBatchResult {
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

      // Refresh this exact fixed set once per SPA search. Starting the refresh
      // is recorded before requests launch, so back-navigation does not restart
      // the same provider work.
      if (!active || refreshedSearches.has(sig)) return;
      refreshedSearches.add(sig);
      const { live } = splitLiveFallbacks(routes, maxLiveFallbacks);
      let cursor = 0;
      const worker = async () => {
        while (active && cursor < live.length) {
          const r = live[cursor++];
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
            url.searchParams.set("live", "1");
            url.searchParams.set("fast", "1");
            if (maxStops != null) url.searchParams.set("max_stops", String(maxStops));
            const response = await fetch(url.toString(), { signal: controller.signal });
            const json = await response.json();
            const elapsed = Math.round(performance.now() - startedAt);
            console.log(JSON.stringify({
              event: "deal_candidate_refresh",
              searchId,
              spot: r.spot ?? r.destination,
              candidateRank:
                r.candidateRank ??
                (r.livePriority != null ? r.livePriority + 1 : null),
              cacheKey: `${r.origin}→${r.destination}→${r.depart.slice(0, 7)}`,
              cacheHit: pricesRef.current.get(key) != null,
              cacheAgeMinutes: null,
              liveRequestStarted: true,
              liveRequestMs: elapsed,
              liveResult: response.ok && json.amount != null ? "price" : (json.reason ?? `http_${response.status}`),
              dropReason: null,
            }));
            if (!active || !response.ok || json.amount == null) continue;
            const refreshed = {
              ...mapPriceResponse(json, !!r.returnDate),
              priceCheckedAt: json.cachedAt ?? new Date().toISOString(),
            };
            const next = new Map(pricesRef.current);
            next.set(key, refreshed);
            pricesRef.current = next;
            spaPriceCache.set(spaCacheKey(r, resolvedCurrency, maxStops), refreshed);
            setPrices(new Map(next));
          } catch {
            // Retain the prior cached fare and its original checked time.
          }
        }
      };
      await Promise.all(Array.from({ length: Math.min(3, live.length) }, worker));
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
