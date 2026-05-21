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
      setPending(0);
      return;
    }

    let cancelled = false;
    setPending(routes.length);

    // Concurrency-limited worker pool. The previous code fanned out 30+
    // /api/flights/price requests in parallel, which on a cold L2 cache
    // meant 30 concurrent Duffel calls hitting their burst limit. Some
    // would 429, the route handler cached the failure as `api_error` for
    // 5 minutes, and the affected cards rendered "—" for that window —
    // even though Duffel actually has inventory for those routes.
    //
    // 6 workers is a pragmatic balance: most requests hit L2 (instant) so
    // total wall time for 30 routes is dominated by the ~5-10 fresh Duffel
    // calls. Spreading those over time keeps every individual call under
    // Duffel's burst threshold.
    const CONCURRENCY = 6;
    const queue: PriceRoute[] = [...routes];

    const processRoute = async (r: PriceRoute) => {
      const key = routeKey(r);
      try {
        if (!r.origin || !r.destination || !r.depart) {
          if (!cancelled) {
            setPrices((prev) => {
              const next = new Map(prev);
              next.set(key, null);
              return next;
            });
          }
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
        if (cancelled) return;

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
          };
        }
        setPrices((prev) => {
          const next = new Map(prev);
          next.set(key, price);
          return next;
        });
      } catch {
        if (!cancelled) {
          setPrices((prev) => {
            const next = new Map(prev);
            next.set(key, null);
            return next;
          });
        }
      } finally {
        if (!cancelled) setPending((n) => n - 1);
      }
    };

    // Spawn N workers; each drains the queue until empty.
    for (let i = 0; i < Math.min(CONCURRENCY, routes.length); i++) {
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
