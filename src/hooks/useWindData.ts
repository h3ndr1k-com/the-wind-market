"use client";

import { useState, useEffect } from "react";
import { HourlyWind } from "@/types";

export function useWindData() {
  const [forecasts, setForecasts] = useState<Map<string, HourlyWind[]> | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;

    async function fetchData() {
      try {
        const res = await fetch("/api/wind");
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
  }, []);

  return { forecasts, loading, error };
}
