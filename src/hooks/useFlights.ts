"use client";

import { useState, useCallback } from "react";
import { FlightOffer } from "@/types";

interface FlightSearchParams {
  origin: string;
  destination: string;
  departureDate: string; // YYYY-MM-DD
  returnDate: string;    // YYYY-MM-DD
}

interface FlightsState {
  offers: FlightOffer[];
  loading: boolean;
  error: string | null;
  isMock: boolean;
}

// Client-side cache to avoid re-fetching the same search
const searchCache = new Map<string, { offers: FlightOffer[]; isMock: boolean }>();

export function useFlights() {
  const [state, setState] = useState<FlightsState>({
    offers: [],
    loading: false,
    error: null,
    isMock: false,
  });

  const searchFlights = useCallback(async (params: FlightSearchParams) => {
    const cacheKey = `${params.origin}-${params.destination}-${params.departureDate}-${params.returnDate}`;
    const cached = searchCache.get(cacheKey);
    if (cached) {
      setState({ offers: cached.offers, loading: false, error: null, isMock: cached.isMock });
      return cached.offers;
    }

    setState((s) => ({ ...s, loading: true, error: null }));

    try {
      const searchParams = new URLSearchParams({
        origin: params.origin,
        destination: params.destination,
        departureDate: params.departureDate,
        returnDate: params.returnDate,
      });

      const res = await fetch(`/api/flights?${searchParams}`);
      if (!res.ok) {
        throw new Error(`Flight search failed: ${res.status}`);
      }

      const data = await res.json();
      const offers: FlightOffer[] = data.offers || [];
      const isMock = !!data.mock;

      searchCache.set(cacheKey, { offers, isMock });
      setState({ offers, loading: false, error: null, isMock });
      return offers;
    } catch (err) {
      const error = err instanceof Error ? err.message : "Failed to search flights";
      setState((s) => ({ ...s, loading: false, error }));
      return [];
    }
  }, []);

  const clearFlights = useCallback(() => {
    setState({ offers: [], loading: false, error: null, isMock: false });
  }, []);

  return {
    ...state,
    searchFlights,
    clearFlights,
  };
}
