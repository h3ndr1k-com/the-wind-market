"use client";

import { useState, useEffect } from "react";
import { HourlyWind } from "@/types";

// /api/wind enforces a hard cap per request (MAX_SPOT_IDS). When the caller
// passes more IDs than this, we chunk the request into parallel sub-fetches.
const API_MAX_IDS_PER_REQUEST = 50;

// Module-level SPA cache — survives client-side navigation within the same tab.
// Key = comma-joined spot ID list. TTL = 5 minutes (wind doesn't change faster).
// Avoids the full re-fetch every time the user navigates back to the home page.
const SPA_CACHE_TTL_MS = 5 * 60 * 1000;
const spaCache = new Map<string, { data: Map<string, HourlyWind[]>; fetchedAt: number }>();

function getCached(key: string): Map<string, HourlyWind[]> | null {
  const entry = spaCache.get(key);
  if (!entry) return null;
  if (Date.now() - entry.fetchedAt > SPA_CACHE_TTL_MS) {
    spaCache.delete(key);
    return null;
  }
  return entry.data;
}

function chunk<T>(arr: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < arr.length; i += size) out.push(arr.slice(i, i + size));
  return out;
}

async function fetchWindChunks(
  spotIds: string[],
  signal?: { cancelled: boolean },
): Promise<Map<string, HourlyWind[]>> {
  const chunks = chunk(spotIds, API_MAX_IDS_PER_REQUEST);
  const results = await Promise.all(
    chunks.map(async (ids) => {
      const res = await fetch(`/api/wind?spotIds=${encodeURIComponent(ids.join(","))}`);
      if (!res.ok) throw new Error(`API returned ${res.status}`);
      return res.json();
    }),
  );
  const map = new Map<string, HourlyWind[]>();
  if (signal?.cancelled) return map;
  for (const json of results) {
    for (const [spotId, hourly] of Object.entries(json.forecasts ?? {})) {
      map.set(spotId, hourly as HourlyWind[]);
    }
  }
  return map;
}

/**
 * Fetches live wind forecasts for the given spot IDs from /api/wind.
 * No-op when `spotIds` is empty — the hook returns null forecasts and
 * loading=false so the UI can render a climatology-only view first.
 *
 * Re-fetches whenever the ID list changes (sport toggle / month change).
 * Chunks transparently when ids.length > the per-request cap.
 */
export function useWindData(spotIds: string[]) {
  const idsKey = spotIds.join(",");

  // Seed state from the SPA cache so back-navigation is instant with no loader.
  const [forecasts, setForecasts] = useState<Map<string, HourlyWind[]> | null>(
    () => (idsKey ? getCached(idsKey) : null),
  );
  const [loading, setLoading] = useState(
    () => spotIds.length > 0 && !getCached(idsKey),
  );
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (spotIds.length === 0) return;
    // Cache hit — data already in state; no fetch needed.
    if (getCached(idsKey)) return;

    const signal = { cancelled: false };
    setLoading(true);
    setError(null);

    fetchWindChunks(spotIds, signal)
      .then((map) => {
        if (signal.cancelled) return;
        spaCache.set(idsKey, { data: map, fetchedAt: Date.now() });
        setForecasts(map);
      })
      .catch((err) => {
        if (signal.cancelled) return;
        setError(err instanceof Error ? err.message : "Failed to fetch wind data");
      })
      .finally(() => {
        if (!signal.cancelled) setLoading(false);
      });

    return () => { signal.cancelled = true; };
  }, [idsKey]); // eslint-disable-line react-hooks/exhaustive-deps

  // Empty list → callers always see null/false regardless of any stale internal state.
  const isEmpty = idsKey === "";
  return {
    forecasts: isEmpty ? null : forecasts,
    loading: isEmpty ? false : loading,
    error: isEmpty ? null : error,
  };
}

/**
 * Idle-priority variant of useWindData for background prefetch. Defers the
 * fetch to `requestIdleCallback` so it doesn't compete with visible-batch
 * requests or block first paint. Same /api/wind endpoint, same cache —
 * Tier 1 and Tier 2 dedupe naturally in `wind-api.ts`.
 *
 * Used on /deals to populate wind for climatology-ranked spots #(visible+1)
 * through #50 so sort modes (Wind Only / Wind Value) can surface a hidden
 * champion without the user having to click Load more first.
 */
export function useWindDataPrefetch(spotIds: string[]) {
  const [forecasts, setForecasts] = useState<Map<string, HourlyWind[]> | null>(null);
  const idsKey = spotIds.join(",");

  useEffect(() => {
    if (spotIds.length === 0) return;

    const signal = { cancelled: false };
    let idleHandle: number | undefined;
    let timeoutHandle: ReturnType<typeof setTimeout> | undefined;

    const start = () => {
      if (signal.cancelled) return;
      fetchWindChunks(spotIds, signal)
        .then((map) => {
          if (signal.cancelled) return;
          setForecasts(map);
        })
        .catch(() => {
          // Prefetch failures are silent — visible-batch fetch is authoritative
          // and will surface real errors. A failed prefetch just means sort
          // modes are less accurate until the user clicks Load more.
        });
    };

    type IdleWindow = Window & {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
      cancelIdleCallback?: (handle: number) => void;
    };
    const w = typeof window !== "undefined" ? (window as IdleWindow) : undefined;

    if (w?.requestIdleCallback) {
      idleHandle = w.requestIdleCallback(start, { timeout: 2000 });
    } else {
      // Fallback for browsers without requestIdleCallback (Safari historically).
      // 500ms is long enough for the visible-batch fetch to fire first.
      timeoutHandle = setTimeout(start, 500);
    }

    return () => {
      signal.cancelled = true;
      if (idleHandle != null && w?.cancelIdleCallback) {
        w.cancelIdleCallback(idleHandle);
      }
      if (timeoutHandle != null) clearTimeout(timeoutHandle);
    };
  }, [idsKey]); // eslint-disable-line react-hooks/exhaustive-deps

  return { forecasts: idsKey === "" ? null : forecasts };
}
