"use client";

import { useEffect, useMemo, useState } from "react";
import type { FlightPrice } from "@/types";
import { useCurrency } from "@/hooks/useCurrency";
import { mapPriceResponse } from "@/lib/flight-price-response";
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

  useEffect(() => {
    if (!opts.origin || !opts.depart || airports.length === 0) {
      setPrice(null);
      setAirport(null);
      setLoading(false);
      setError(null);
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
            if (!res.ok || json.amount == null) return { destination, price: null as FlightPrice | null };
            return {
              destination,
              price: mapPriceResponse(json, !!opts.returnDate),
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
        setError(best ? null : "no_results");
      } catch (err) {
        if (cancelled) return;
        setError(err instanceof Error ? err.message : "Failed to fetch price");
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

  return { price, airport, loading, error };
}
