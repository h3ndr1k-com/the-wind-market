"use client";

import { useEffect, useState } from "react";
import type { PriceQuartiles } from "@/lib/amadeus";

interface UseFlightPriceAnalysisOptions {
  origin: string | null | undefined;
  destination: string;
  departureDate: string | null | undefined;
  currency?: string;
}

interface UseFlightPriceAnalysisResult {
  quartiles: PriceQuartiles | null;
  loading: boolean;
}

// Cross-card memoization: deduplicate concurrent requests for the same route.
// Without this, rendering 10 DealCards that all point YUL→CUN would fire 10
// identical analytics calls before any landed. With it, they share one promise.
type CacheEntry = Promise<PriceQuartiles | null> | PriceQuartiles | null;
const INFLIGHT = new Map<string, CacheEntry>();

function cacheKey(
  origin: string,
  destination: string,
  departureDate: string,
  currency: string
): string {
  return `${origin}|${destination}|${departureDate}|${currency}`.toUpperCase();
}

/**
 * Fetches historical price quartiles for a route. Returns null + loading=false
 * when the route has no analytics data or credentials are missing — callers
 * treat null as "no deal comparison available" and render the live price alone.
 */
export function useFlightPriceAnalysis(
  opts: UseFlightPriceAnalysisOptions
): UseFlightPriceAnalysisResult {
  const { origin, destination, departureDate, currency = "EUR" } = opts;
  const [quartiles, setQuartiles] = useState<PriceQuartiles | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!origin || !destination || !departureDate) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- Resetting derived state when query params clear is the natural shape for an effect-driven async fetch.
      setQuartiles(null);
      setLoading(false);
      return;
    }

    const key = cacheKey(origin, destination, departureDate, currency);
    const cached = INFLIGHT.get(key);

    // Resolved cache hit
    if (cached && !(cached instanceof Promise)) {
      setQuartiles(cached);
      setLoading(false);
      return;
    }

    let cancelled = false;
    setLoading(true);

    const promise =
      cached instanceof Promise
        ? cached
        : (async () => {
            const url = new URL(
              "/api/flights/price-analysis",
              window.location.origin
            );
            url.searchParams.set("origin", origin.toUpperCase());
            url.searchParams.set("destination", destination.toUpperCase());
            url.searchParams.set("departureDate", departureDate);
            url.searchParams.set("currency", currency);
            try {
              const res = await fetch(url.toString());
              if (!res.ok) return null;
              const json = (await res.json()) as { quartiles: PriceQuartiles | null };
              return json.quartiles;
            } catch {
              return null;
            }
          })();

    if (!(cached instanceof Promise)) {
      INFLIGHT.set(key, promise);
    }

    promise.then((q) => {
      // Replace in-flight promise with resolved value so next caller hits fast path.
      INFLIGHT.set(key, q);
      if (!cancelled) {
        setQuartiles(q);
        setLoading(false);
      }
    });

    return () => {
      cancelled = true;
    };
  }, [origin, destination, departureDate, currency]);

  return { quartiles, loading };
}
