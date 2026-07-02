"use client";

import { useState, useEffect } from "react";
import { FlightPrice } from "@/types";
import { useCurrency } from "@/hooks/useCurrency";
import { useRegisterPrice } from "@/contexts/price-registry";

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
  // Max Stops preference: 0=nonstop, 1, 2, or null/undefined=any. Sent as
  // &max_stops= and folded into the effect deps so a nonstop request doesn't
  // reuse a ≤1-stop result from a prior render.
  maxStops?: number | null;
  // Optional PriceRegistry key. When set, the resolved price (or null on
  // unavailable) is broadcast to the registry so parent components can sort
  // on it. No-op when omitted or when no provider is mounted above the hook.
  spotId?: string;
}

interface UseFlightPriceResult {
  price: FlightPrice | null;
  loading: boolean;
  error: string | null;
  unavailable: boolean;
  // Skyscanner URL surfaced by the API even when no price is available.
  // Used to render a "Find flights on Skyscanner →" CTA instead of a dead "—"
  // for routes where Duffel has no inventory and the estimate table also misses.
  unavailableDeepLink: string | null;
}

const DEBOUNCE_MS = 600;

export function useFlightPrice(opts: UseFlightPriceOptions): UseFlightPriceResult {
  const [price, setPrice] = useState<FlightPrice | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [unavailable, setUnavailable] = useState(false);
  const [unavailableDeepLink, setUnavailableDeepLink] = useState<string | null>(null);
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
      setUnavailableDeepLink(null);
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
        if (opts.maxStops != null) url.searchParams.set("max_stops", String(opts.maxStops));

        const res = await fetch(url.toString());
        if (cancelled) return;

        const json = await res.json();

        if (!res.ok) {
          setError(json.error ?? `API returned ${res.status}`);
          setPrice(null);
          setUnavailable(false);
          setUnavailableDeepLink(null);
          return;
        }

        if (json.amount === null || json.amount === undefined) {
          // API returned 200 but no results. Preserve the Skyscanner deep-link
          // (if the server provided one) so the chip can render a CTA instead
          // of a dead em-dash.
          setPrice(null);
          setUnavailable(true);
          setUnavailableDeepLink(json.deepLinkUrl ?? null);
          setError(null);
        } else {
          setPrice({
            amount: String(json.amount),
            currency: json.currency,
            isRoundTrip: !!opts.returnDate,
            deepLinkUrl: json.deepLinkUrl ?? "",
            flightOfferId: json.flightOfferId ?? "",
            lastTicketingDate: json.lastTicketingDate ?? null,
            isSplit: json.isSplit,
            isMock: json.reason === "mock",
            outboundStops: json.outboundStops,
            returnStops: json.returnStops,
            stopsExceedFilter: json.stopsExceedFilter,
            outboundDurationMin: json.outboundDurationMin,
            returnDurationMin: json.returnDurationMin,
            outboundDepartTime: json.outboundDepartTime,
            outboundArrivalTime: json.outboundArrivalTime,
            returnDepartTime: json.returnDepartTime,
            returnArrivalTime: json.returnArrivalTime,
            carrier: json.carrier,
            carrierIata: json.carrierIata,
            median90d: json.median90d ?? null,
            sampleCount: json.sampleCount ?? 0,
            isDeal: !!json.isDeal,
            discountPct: json.discountPct ?? 0,
          });
          setUnavailable(false);
          setUnavailableDeepLink(null);
          setError(null);
        }
      } catch (err) {
        if (cancelled) return;
        setError(err instanceof Error ? err.message : "Failed to fetch price");
        setPrice(null);
        setUnavailable(false);
        setUnavailableDeepLink(null);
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
    opts.maxStops,
    effectiveCurrency,
  ]);

  // Broadcast price to the PriceRegistry when consumers provide a spotId.
  // No-op when opts.spotId is undefined or the provider is absent.
  const priceEur: number | null | undefined =
    !opts.origin || !opts.depart
      ? null // explicit: no-origin/no-date means "not applicable" — register as null
      : loading
      ? undefined // undefined = skip registration, keep prior value
      : unavailable || !price
      ? null
      : parseFloat(price.amount);

  useRegisterPrice(opts.spotId, priceEur);

  return { price, loading, error, unavailable, unavailableDeepLink };
}
