"use client";

import { useEffect, useState } from "react";

// Mirror of the response shape from /api/destinations. Defined inline so
// the hook is self-contained; the endpoint owns the source-of-truth type
// definition. When the endpoint grows fields (e.g. isDeal in Phase 03.6),
// extend both this interface and the route's DestinationRanked together.
export interface DestinationRanked {
  id: string;
  name: string;
  country: string;
  primaryAirport: string;
  spotCount: number;
  hasTransfer: boolean;
  bestSpotId: string;
  avgWindKts: number;
  peakWindKts: number;
  kiteableDaysPct: number;
  dominantDirectionDeg: number;
  flightPriceAmount: number | null;
  flightPriceCurrency: string | null;
  windValueStars: number;
  constituentSpotIds: string[];
  // Phase 03.6 — true when current price is below the rolling 90-day
  // median by MEDIAN_DEAL_THRESHOLD (default 0.7) AND the route has at
  // least 5 historical samples.
  isDeal: boolean;
  median90d: number | null;
  median90dSampleCount: number;
  sortPriceAmount: number | null;
  priceKind: "cached" | "estimate" | "unavailable";
  valueHoursPer100: number | null;
  rank: number;
}

export interface UseDealsQuery {
  origin?: string;
  from?: string;
  to?: string;
  sport?: "kite" | "wing" | "windsurf";
  sort?: "wind-value" | "wind-only" | "best-price";
  page?: number;
  pageSize?: number;
  minWind?: number;
}

export interface UseDealsResult {
  destinations: DestinationRanked[];
  totalCount: number;
  page: number;
  pageSize: number;
  loading: boolean;
  error: string | null;
}

const DEBOUNCE_MS = 300;

function buildUrl(query: UseDealsQuery): string {
  const params = new URLSearchParams();
  if (query.origin) params.set("origin", query.origin);
  if (query.from) params.set("from", query.from);
  if (query.to) params.set("to", query.to);
  if (query.sport) params.set("sport", query.sport);
  if (query.sort) params.set("sort", query.sort);
  if (query.page) params.set("page", String(query.page));
  if (query.pageSize) params.set("pageSize", String(query.pageSize));
  if (query.minWind) params.set("minWind", String(query.minWind));
  const qs = params.toString();
  return qs ? `/api/destinations?${qs}` : "/api/destinations";
}

/**
 * Client-side hook for the server-side ranked destination list.
 * Replaces the useWindData + useWindDataPrefetch + client-side ranker
 * stack on /deals (lift-and-shift Phase 03.5).
 *
 * /spots/[id] continues using useWindData — per-spot wind is still the
 * correct shape for spot detail; only /deals lifts to the destination
 * endpoint.
 */
export function useDeals(query: UseDealsQuery): UseDealsResult {
  const [destinations, setDestinations] = useState<DestinationRanked[]>([]);
  const [totalCount, setTotalCount] = useState(0);
  const [page, setPage] = useState(query.page ?? 1);
  const [pageSize, setPageSize] = useState(query.pageSize ?? 20);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    const controller = new AbortController();
    // eslint-disable-next-line react-hooks/set-state-in-effect -- start-of-fetch loading flag for a query change; the fetch itself is async.
    setLoading(true);
    setError(null);

    const timeoutId = setTimeout(async () => {
      try {
        const res = await fetch(buildUrl(query), { signal: controller.signal });
        if (cancelled) return;
        const json = await res.json();
        if (!res.ok) {
          setError(json.error ?? `request failed (${res.status})`);
          setDestinations([]);
          setTotalCount(0);
          return;
        }
        setDestinations(json.destinations ?? []);
        setTotalCount(json.totalCount ?? 0);
        setPage(json.page ?? 1);
        setPageSize(json.pageSize ?? 20);
      } catch (err) {
        if (cancelled) return;
        if (err instanceof Error && err.name === "AbortError") return;
        setError(err instanceof Error ? err.message : "fetch failed");
        setDestinations([]);
        setTotalCount(0);
      } finally {
        if (!cancelled) setLoading(false);
      }
    }, DEBOUNCE_MS);

    return () => {
      cancelled = true;
      controller.abort();
      clearTimeout(timeoutId);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    query.origin,
    query.from,
    query.to,
    query.sport,
    query.sort,
    query.page,
    query.pageSize,
    query.minWind,
  ]);

  return { destinations, totalCount, page, pageSize, loading, error };
}
