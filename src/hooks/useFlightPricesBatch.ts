"use client";

import { useEffect, useRef, useState } from "react";
import { FlightPrice } from "@/types";
import { useCurrency } from "@/hooks/useCurrency";

export interface PriceRoute {
  origin: string;
  destination: string;
  depart: string;
  returnDate?: string | null;
  adults?: number;
  currency?: string;
}

export function routeKey(r: Pick<PriceRoute, "origin" | "destination" | "depart">): string {
  return `${r.origin.toUpperCase()}:${r.destination.toUpperCase()}:${r.depart}`;
}

interface UseFlightPricesBatchResult {
  prices: Map<string, FlightPrice | null>;
  loading: boolean;
}

export function useFlightPricesBatch(routes: PriceRoute[]): UseFlightPricesBatchResult {
  const [prices, setPrices] = useState<Map<string, FlightPrice | null>>(new Map());
  const [pending, setPending] = useState(0);
  const lastKeyRef = useRef<string>("");
  // Mirror of `prices` accessible inside effects/workers without re-running on
  // every Map mutation. Used to dedupe the queue against already-resolved
  // routes when sig changes mid-flight (e.g. windValue sort shuffling as
  // prices stream in).
  const pricesRef = useRef<Map<string, FlightPrice | null>>(prices);
  // Routes that have a fetch in flight right now. Prevents the new batch from
  // re-queuing a route the old (cancelled-but-still-resolving) batch is
  // already working on.
  const inFlightRef = useRef<Set<string>>(new Set());
  const { currency: resolvedCurrency } = useCurrency();

  // The routes array changes identity on every render. Build a stable key
  // from the routes contents so we only refetch when something material
  // actually changed. resolvedCurrency is folded in so the sig flips when
  // the user picks a new currency in Profile > Preferences.
  const sig = routes
    .map((r) => `${r.origin}|${r.destination}|${r.depart}|${r.returnDate ?? ""}|${r.adults ?? 1}|${r.currency ?? resolvedCurrency}`)
    .join(",");

  useEffect(() => {
    if (sig === lastKeyRef.current) return;
    lastKeyRef.current = sig;

    if (!routes.length) {
      setPrices(new Map());
      pricesRef.current = new Map();
      setPending(0);
      return;
    }

    // Dedupe against already-resolved routes (pricesRef) and routes the previous
    // (possibly-cancelled-but-still-resolving) batch is already fetching
    // (inFlightRef). Without this, every sort shuffle re-queued the same 30
    // routes and tripped the 120/min rate limiter.
    const queue: PriceRoute[] = routes.filter((r) => {
      const k = routeKey(r);
      return !pricesRef.current.has(k) && !inFlightRef.current.has(k);
    });

    if (queue.length === 0) {
      setPending(inFlightRef.current.size);
      return;
    }

    let cancelled = false;
    setPending((n) => n + queue.length);

    // Concurrency-limited worker pool. 6 workers balances L2-cache hits
    // (instant) against fresh Duffel calls under their burst threshold.
    const CONCURRENCY = 6;

    // commit() updates pricesRef SYNCHRONOUSLY before scheduling the React
    // re-render. Without this, the ref lagged behind during sig storms —
    // the next effect's dedup filter saw the old map and re-queued routes
    // whose setPrices was still in React's update queue. Symptom on /deals:
    // AUA fetched 5x in 20s.
    const commit = (key: string, value: FlightPrice | null) => {
      const next = new Map(pricesRef.current);
      next.set(key, value);
      pricesRef.current = next;
      setPrices(next);
    };

    const processRoute = async (r: PriceRoute) => {
      const key = routeKey(r);
      inFlightRef.current.add(key);
      try {
        if (!r.origin || !r.destination || !r.depart) {
          commit(key, null);
          return;
        }
        const url = new URL("/api/flights/price", window.location.origin);
        url.searchParams.set("origin", r.origin.toUpperCase());
        url.searchParams.set("destination", r.destination.toUpperCase());
        url.searchParams.set("depart", r.depart);
        if (r.returnDate) url.searchParams.set("return", r.returnDate);
        url.searchParams.set("adults", String(r.adults ?? 1));
        url.searchParams.set("currency", r.currency ?? resolvedCurrency);

        const res = await fetch(url.toString());
        const json = await res.json();

        // Always commit the resolved price, even if `cancelled` is true.
        // The network call already happened; dropping the result would force
        // the next sig change to re-fetch — root cause of the rate-limit
        // cascade on /deals.
        let price: FlightPrice | null = null;
        if (res.ok && json.amount != null) {
          price = {
            amount: String(json.amount),
            currency: json.currency,
            isRoundTrip: !!r.returnDate,
            deepLinkUrl: json.deepLinkUrl ?? "",
            flightOfferId: "",
            lastTicketingDate: null,
            isMock: json.reason === "mock",
            outboundStops: json.outboundStops,
            outboundDurationMin: json.outboundDurationMin,
            outboundDepartTime: json.outboundDepartTime,
            carrier: json.carrier,
            carrierIata: json.carrierIata,
            median90d: json.median90d ?? null,
            sampleCount: json.sampleCount ?? 0,
            isDeal: !!json.isDeal,
            discountPct: json.discountPct ?? 0,
          };
        }
        commit(key, price);
      } catch {
        commit(key, null);
      } finally {
        inFlightRef.current.delete(key);
        setPending((n) => Math.max(0, n - 1));
      }
    };

    // Spawn N workers; each drains the queue until empty.
    for (let i = 0; i < Math.min(CONCURRENCY, queue.length); i++) {
      (async () => {
        while (!cancelled) {
          const r = queue.shift();
          if (!r) return;
          await processRoute(r);
        }
      })();
    }

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sig]);

  return { prices, loading: pending > 0 };
}
