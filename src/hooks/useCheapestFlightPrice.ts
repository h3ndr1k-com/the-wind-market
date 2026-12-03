"use client";

import { useEffect, useMemo, useState } from "react";
import type { FlightPrice } from "@/types";
import { useCurrency } from "@/hooks/useCurrency";
import { classifyPriceOutcome, mapPriceResponse } from "@/lib/flight-price-response";
import { pickCheapestAirportPrice } from "@/lib/spot-airports";

interface Options {
  origin: string | null;
  airports: string[];
  depart: string | null;
  returnDate?: string | null;
  maxStops?: number | null;
  currency?: string;
  live?: boolean;
}

interface Result {
  price: FlightPrice | null;
  airport: string | null;
  loading: boolean;
  error: string | null;
  unavailableReason: string | null;
}

const DEBOUNCE_MS = 400;

/**
 * Live/discovery price for several destination airports; returns the cheapest.
 * Used by Check flight when a spot has altAirports.
 */
export function useCheapestFlightPrice(opts: Options): Result {
  const { currency: resolved } = useCurrency(opts.origin);
  const currency = opts.currency ?? resolved;
  const airports = useMemo(
    () =>
      [...new Set(opts.airports.map((a) => a.trim().toUpperCase()).filter(Boolean))],
    [opts.airports],
  );
  const [price, setPrice] = useState<FlightPrice | null>(null);
  const [airport, setAirport] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [unavailableReason, setUnavailableReason] = useState<string | null>(null);

  useEffect(() => {
    if (!opts.origin || !opts.depart || airports.length === 0) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- reset the result when the route inputs go missing; deriving it instead would briefly show the previous route's fare when inputs return.
      setPrice(null);
      setAirport(null);
      setLoading(false);
      setError(null);
      setUnavailableReason(null);
      return;
    }

    let cancelled = false;
    setLoading(true);
    const timeoutId = setTimeout(async () => {
      try {
        const results = await Promise.all(
          airports.map(async (destination) => {
            const url = new URL("/api/flights/price", window.location.origin);
            url.searchParams.set("origin", opts.origin!.toUpperCase());
            url.searchParams.set("destination", destination);
            url.searchParams.set("depart", opts.depart!);
            if (opts.returnDate) url.searchParams.set("return", opts.returnDate);
            url.searchParams.set("adults", "1");
            url.searchParams.set("currency", currency);
            if (opts.maxStops != null) {
              url.searchParams.set("max_stops", String(opts.maxStops));
            }
            if (opts.live) url.searchParams.set("live", "1");
            const res = await fetch(url.toString());
            const json = await res.json();
            const outcome = classifyPriceOutcome(res.ok, json);
            if (outcome !== "price") {
              return {
                destination,
                price: null as FlightPrice | null,
                reason: typeof json.reason === "string" ? json.reason : outcome,
              };
            }
            return {
              destination,
              price: mapPriceResponse(json, !!opts.returnDate),
              reason: null as string | null,
            };
          }),
        );
        if (cancelled) return;
        const map = new Map(
          results.map((r) => [r.destination, r.price] as const),
        );
        const best = pickCheapestAirportPrice(map);
        setPrice(best?.price ?? null);
        setAirport(best?.airport ?? airports[0] ?? null);
        if (best) {
          setError(null);
          setUnavailableReason(null);
        } else {
          const reasons = results.map((r) => r.reason).filter((r): r is string => !!r);
          const reason = reasons.every((r) => r === "unreliable_quote")
            ? "unreliable_quote"
            : reasons.find((r) => r === "no_results") ?? reasons[0] ?? "no_results";
          setError(reason);
          setUnavailableReason(reason);
        }
      } catch (err) {
        if (cancelled) return;
        setError(err instanceof Error ? err.message : "Failed to fetch price");
        setUnavailableReason(null);
        setPrice(null);
        setAirport(null);
      } finally {
        if (!cancelled) setLoading(false);
      }
    }, DEBOUNCE_MS);

    return () => {
      cancelled = true;
      clearTimeout(timeoutId);
    };
  }, [
    opts.origin,
    opts.depart,
    opts.returnDate,
    opts.maxStops,
    opts.live,
    currency,
    airports,
  ]);

  return { price, airport, loading, error, unavailableReason };
}
