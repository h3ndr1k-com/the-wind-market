"use client";

import { useState, useEffect } from "react";
import { FlightPrice } from "@/types";
import { useCurrency } from "@/hooks/useCurrency";

interface UseFlightPriceOptions {
  origin: string | null | undefined;
  destination: string;
  depart: string | null;
  returnDate?: string | null;
  adults?: number;
  // Optional override. When omitted (the common case), the hook resolves the
  // currency from the user's Profile > Preferences with an origin-airport
  // smart default — see useCurrency.
  currency?: string;
}

interface UseFlightPriceResult {
  price: FlightPrice | null;
  loading: boolean;
  error: string | null;
  unavailable: boolean;
}

const DEBOUNCE_MS = 600;

export function useFlightPrice(opts: UseFlightPriceOptions): UseFlightPriceResult {
  const [price, setPrice] = useState<FlightPrice | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [unavailable, setUnavailable] = useState(false);
  const { currency: resolvedCurrency } = useCurrency();
  const effectiveCurrency = opts.currency ?? resolvedCurrency;

  useEffect(() => {
    // FAIL-01: missing origin/destination/depart → immediate null return,
    // zero network requests. Some kite spots have no nearestAirport assigned
    // (empty string), which would otherwise 400 the API every render.
    if (!opts.origin || !opts.destination || !opts.depart) {
      setPrice(null);
      setLoading(false);
      setError(null);
      setUnavailable(false);
      return;
    }

    let cancelled = false;
    setLoading(true);

    const timeoutId = setTimeout(async () => {
      try {
        const url = new URL("/api/flights/price", window.location.origin);
        url.searchParams.set("origin", opts.origin!.toUpperCase());
        url.searchParams.set("destination", opts.destination.toUpperCase());
        url.searchParams.set("depart", opts.depart!);
        if (opts.returnDate) url.searchParams.set("return", opts.returnDate);
        url.searchParams.set("adults", String(opts.adults ?? 1));
        url.searchParams.set("currency", effectiveCurrency);

        const res = await fetch(url.toString());
        if (cancelled) return;

        const json = await res.json();

        if (!res.ok) {
          setError(json.error ?? `API returned ${res.status}`);
          setPrice(null);
          setUnavailable(false);
          return;
        }

        if (json.amount === null || json.amount === undefined) {
          // API returned 200 but no results
          setPrice(null);
          setUnavailable(true);
          setError(null);
        } else {
          setPrice({
            amount: String(json.amount),
            currency: json.currency,
            isRoundTrip: !!opts.returnDate,
            deepLinkUrl: json.deepLinkUrl ?? "",
            flightOfferId: "",
            lastTicketingDate: null,
            isMock: json.reason === "mock",
            outboundStops: json.outboundStops,
            outboundDurationMin: json.outboundDurationMin,
            outboundDepartTime: json.outboundDepartTime,
            carrier: json.carrier,
            carrierIata: json.carrierIata,
          });
          setUnavailable(false);
          setError(null);
        }
      } catch (err) {
        if (cancelled) return;
        setError(err instanceof Error ? err.message : "Failed to fetch price");
        setPrice(null);
        setUnavailable(false);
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
    opts.destination,
    opts.depart,
    opts.returnDate,
    opts.adults,
    effectiveCurrency,
  ]);

  return { price, loading, error, unavailable };
}
