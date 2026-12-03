"use client";

import { useState, useEffect } from "react";
import { FlightPrice } from "@/types";
import { useCurrency } from "@/hooks/useCurrency";
import { useRegisterPrice } from "@/contexts/price-registry";
import { mapPriceResponse } from "@/lib/flight-price-response";
import {
  liveQuoteSessionKey,
  readLiveQuoteSession,
  writeLiveQuoteSession,
} from "@/lib/live-quote-reuse";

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
  // Commitment surfaces use a genuinely current provider quote instead of a
  // discovery-cache read.
  live?: boolean;
}

interface UseFlightPriceResult {
  price: FlightPrice | null;
  loading: boolean;
  error: string | null;
  unavailable: boolean;
  // Quote-path reason when amount is null: "no_results", "unreliable_quote", …
  unavailableReason: string | null;
  // Skyscanner URL surfaced by the API even when no price is available.
  // Used to render a "Find flights on Skyscanner →" CTA instead of a dead "—"
  // for routes where Duffel has no inventory and the estimate table also misses.
  unavailableDeepLink: string | null;
}

const DEBOUNCE_MS = 600;

function applyPriceJson(
  json: {
    amount?: number | string | null;
    deepLinkUrl?: string | null;
    error?: string;
    reason?: string;
    cachedAt?: string;
  },
  isRoundTrip: boolean,
  setPrice: (p: FlightPrice | null) => void,
  setUnavailable: (v: boolean) => void,
  setUnavailableDeepLink: (v: string | null) => void,
  setUnavailableReason: (v: string | null) => void,
  setError: (v: string | null) => void,
): void {
  if (json.amount === null || json.amount === undefined) {
    setPrice(null);
    setUnavailable(true);
    setUnavailableDeepLink(json.deepLinkUrl ?? null);
    setUnavailableReason(typeof json.reason === "string" ? json.reason : null);
    setError(null);
    return;
  }
  setPrice(mapPriceResponse(json as Parameters<typeof mapPriceResponse>[0], isRoundTrip));
  setUnavailable(false);
  setUnavailableDeepLink(null);
  setUnavailableReason(null);
  setError(null);
}

export function useFlightPrice(opts: UseFlightPriceOptions): UseFlightPriceResult {
  const [price, setPrice] = useState<FlightPrice | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [unavailable, setUnavailable] = useState(false);
  const [unavailableReason, setUnavailableReason] = useState<string | null>(null);
  const [unavailableDeepLink, setUnavailableDeepLink] = useState<string | null>(null);
  // Prefer the trip origin on this fetch so Auto currency follows the route
  // being priced (BER→EUR) rather than a stale localStorage airport.
  const { currency: resolvedCurrency } = useCurrency(opts.origin);
  const effectiveCurrency = opts.currency ?? resolvedCurrency;

  useEffect(() => {
    // FAIL-01: missing origin/destination/depart → immediate null return,
    // zero network requests. Some kite spots have no nearestAirport assigned
    // (empty string), which would otherwise 400 the API every render.
    if (!opts.origin || !opts.destination || !opts.depart) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- reset the result when the route inputs go missing; deriving it instead would briefly show the previous route's fare when inputs return.
      setPrice(null);
      setLoading(false);
      setError(null);
      setUnavailable(false);
      setUnavailableReason(null);
      setUnavailableDeepLink(null);
      return;
    }

    let cancelled = false;
    setLoading(true);

    const timeoutId = setTimeout(async () => {
      try {
        const isRoundTrip = !!opts.returnDate;
        // live=1: honour a sessionStorage quote younger than ~15 min for the
        // same route/dates/stops/adults so a second Check flight click is
        // instant (mirrors server L1/L2 reuse TTL).
        if (opts.live) {
          const key = liveQuoteSessionKey({
            origin: opts.origin!,
            destination: opts.destination,
            depart: opts.depart!,
            returnDate: opts.returnDate,
            adults: opts.adults,
            maxStops: opts.maxStops,
            currency: effectiveCurrency,
          });
          const hit = readLiveQuoteSession(key);
          if (hit) {
            if (cancelled) return;
            applyPriceJson(
              hit.body as {
                amount?: number | string | null;
                deepLinkUrl?: string | null;
                reason?: string;
                cachedAt?: string;
              },
              isRoundTrip,
              setPrice,
              setUnavailable,
              setUnavailableDeepLink,
              setUnavailableReason,
              setError,
            );
            setLoading(false);
            return;
          }
        }

        const url = new URL("/api/flights/price", window.location.origin);
        url.searchParams.set("origin", opts.origin!.toUpperCase());
        url.searchParams.set("destination", opts.destination.toUpperCase());
        url.searchParams.set("depart", opts.depart!);
        if (opts.returnDate) url.searchParams.set("return", opts.returnDate);
        url.searchParams.set("adults", String(opts.adults ?? 1));
        url.searchParams.set("currency", effectiveCurrency);
        if (opts.maxStops != null) url.searchParams.set("max_stops", String(opts.maxStops));
        if (opts.live) {
          url.searchParams.set("live", "1");
          url.searchParams.set("fast", "1");
        }

        const res = await fetch(url.toString());
        if (cancelled) return;

        const json = await res.json();

        if (!res.ok) {
          setError(json.error ?? `API returned ${res.status}`);
          setPrice(null);
          setUnavailable(false);
          setUnavailableReason(typeof json.reason === "string" ? json.reason : json.error ?? null);
          setUnavailableDeepLink(null);
          return;
        }

        applyPriceJson(
          json,
          isRoundTrip,
          setPrice,
          setUnavailable,
          setUnavailableDeepLink,
          setUnavailableReason,
          setError,
        );

        // Cache successful live quotes for the reuse TTL.
        if (
          opts.live &&
          json.amount !== null &&
          json.amount !== undefined
        ) {
          writeLiveQuoteSession(
            liveQuoteSessionKey({
              origin: opts.origin!,
              destination: opts.destination,
              depart: opts.depart!,
              returnDate: opts.returnDate,
              adults: opts.adults,
              maxStops: opts.maxStops,
              currency: effectiveCurrency,
            }),
            json,
            typeof json.cachedAt === "string"
              ? json.cachedAt
              : new Date().toISOString(),
          );
        }
      } catch (err) {
        if (cancelled) return;
        setError(err instanceof Error ? err.message : "Failed to fetch price");
        setPrice(null);
        setUnavailable(false);
        setUnavailableReason(null);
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
    opts.live,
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

  return { price, loading, error, unavailable, unavailableReason, unavailableDeepLink };
}
