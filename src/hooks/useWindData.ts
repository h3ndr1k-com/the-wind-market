"use client";

import { useState, useEffect } from "react";
import { HourlyWind } from "@/types";

/**
 * Fetches live wind forecasts for the given spot IDs from /api/wind.
 * No-op when `spotIds` is empty — the hook returns null forecasts and
 * loading=false so the UI can render a climatology-only view first.
 *
 * Re-fetches whenever the ID list changes (sport toggle / month change).
 */
export function useWindData(spotIds: string[]) {
  const [forecasts, setForecasts] = useState<Map<string, HourlyWind[]> | null>(null);
  const [loading, setLoading] = useState(spotIds.length > 0);
  const [error, setError] = useState<string | null>(null);
  const idsKey = spotIds.join(",");

  useEffect(() => {
    if (spotIds.length === 0) {
      setForecasts(null);
      setLoading(false);
      return;
    }

    let cancelled = false;
    setLoading(true);
    setError(null);

    async function fetchData() {
      try {
        const res = await fetch(`/api/wind?spotIds=${encodeURIComponent(idsKey)}`);
        if (!res.ok) throw new Error(`API returned ${res.status}`);
        const json = await res.json();

        if (cancelled) return;

        const map = new Map<string, HourlyWind[]>();
        for (const [spotId, hourly] of Object.entries(json.forecasts)) {
          map.set(spotId, hourly as HourlyWind[]);
        }
        setForecasts(map);
      } catch (err) {
        if (cancelled) return;
        setError(err instanceof Error ? err.message : "Failed to fetch wind data");
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    fetchData();
    return () => { cancelled = true; };
  }, [idsKey]); // eslint-disable-line react-hooks/exhaustive-deps

  return { forecasts, loading, error };
}
