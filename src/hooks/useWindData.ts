"use client";

import { useState, useEffect } from "react";
import { HourlyWind } from "@/types";
import type { SportMode } from "@/components/providers/sport-mode-provider";

export interface WindSummary {
  windScore: number;
  avgWindSpeedKts: number;
  peakWindSpeedKts: number;
  dominantDirection: number;
  kiteableDays: number;
  totalDays: number;
  kiteableDaysPct: number;
  rideableHoursPct: number;
  avgGustSpeedKts: number;
}

/** Compact live-wind path for homepage cards (no hourly JSON payload). */
export function useWindSummaries(spotIds: string[], sportMode: SportMode) {
  const idsKey = spotIds.join(",");
  const cacheKey = `${sportMode}:${idsKey}`;
  const [summaries, setSummaries] = useState<Map<string, WindSummary> | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!idsKey) return;
    const controller = new AbortController();
    fetch(
      `/api/wind?spotIds=${encodeURIComponent(idsKey)}&summary=1&sport=${sportMode}`,
      { signal: controller.signal },
    )
      .then(async (res) => {
        if (!res.ok) throw new Error(`API returned ${res.status}`);
        const json = (await res.json()) as {
          summaries?: Record<string, WindSummary>;
        };
        const next = new Map(Object.entries(json.summaries ?? {}));
        setSummaries(next);
        // Clear any error left by a previous failed fetch — without this the
        // homepage error banner sticks even after a successful retry.
        setError(null);
      })
      .catch((err) => {
        if (controller.signal.aborted) return;
        setError(err instanceof Error ? err.message : "Failed to fetch wind data");
      });
    return () => controller.abort();
  }, [cacheKey, idsKey, sportMode]);

  return { summaries: idsKey ? summaries : null, error: idsKey ? error : null };
}

// /api/wind enforces a hard cap per request (MAX_SPOT_IDS). When the caller
// passes more IDs than this, we chunk the request into parallel sub-fetches.
const API_MAX_IDS_PER_REQUEST = 50;

// Module-level SPA cache — survives client-side navigation within the same tab.
// Key = comma-joined spot ID list. TTL = 30 minutes (matches L2 Supabase cache
// floor; wind forecasts don't update faster than this at the source).
// Persisted to localStorage so a full page reload still hits cache instead of
// burning a fresh /api/wind round-trip on every revisit.
const SPA_CACHE_TTL_MS = 30 * 60 * 1000;
const LS_KEY = "kite_wind_cache_v1";
const spaCache = new Map<string, { data: Map<string, HourlyWind[]>; fetchedAt: number }>();

type PersistedEntry = { fetchedAt: number; forecasts: Record<string, HourlyWind[]> };
type PersistedStore = Record<string, PersistedEntry>;

function readLS(): PersistedStore {
  if (typeof window === "undefined") return {};
  try {
    const raw = localStorage.getItem(LS_KEY);
    return raw ? (JSON.parse(raw) as PersistedStore) : {};
  } catch {
    return {};
  }
}

function writeLS(store: PersistedStore) {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(LS_KEY, JSON.stringify(store));
  } catch {
    // Quota or privacy mode — silently degrade to in-memory only.
  }
}

// A cache entry with no usable forecasts is an artifact of a past outage
// (the API used to 200 with all-empty arrays, which then sat in localStorage
// for 30 min). Treat as a miss and purge, so recovery is one navigation away.
function hasUsableData(map: Map<string, HourlyWind[]>): boolean {
  for (const hourly of map.values()) {
    if (hourly.length > 0) return true;
  }
  return false;
}

// Memory-only cache read, safe to call during render. Unlike getCached it never
// touches localStorage, so it returns null on the server and on a cold client —
// the two cases that must match for hydration. A hit only ever happens on a
// client-side remount within the tab, which the server never rendered.
export function getCachedFromMemory(key: string): Map<string, HourlyWind[]> | null {
  const memEntry = spaCache.get(key);
  if (!memEntry) return null;
  if (Date.now() - memEntry.fetchedAt > SPA_CACHE_TTL_MS || !hasUsableData(memEntry.data)) {
    spaCache.delete(key);
    return null;
  }
  return memEntry.data;
}

/**
 * Mount/key-change seed: what `forecasts` and `loading` should be before any
 * effect runs, given a memory-cache hit. A warm hit must report loading=false
 * in the SAME render, not one commit later — /deals' loader gate reads
 * `loading` and a single true frame arms a 400ms min-duration spinner over
 * data that is already in hand.
 */
export function windSeedState(
  idCount: number,
  cached: Map<string, HourlyWind[]> | null,
): { forecasts: Map<string, HourlyWind[]> | null; loading: boolean } {
  return { forecasts: cached, loading: idCount > 0 && cached === null };
}

function getCached(key: string): Map<string, HourlyWind[]> | null {
  // Memory hit
  const fromMemory = getCachedFromMemory(key);
  if (fromMemory) return fromMemory;
  // localStorage hit (post-reload). Rehydrate into memory so subsequent calls
  // skip the JSON.parse cost.
  const ls = readLS();
  const entry = ls[key];
  if (!entry) return null;
  const map = new Map<string, HourlyWind[]>(Object.entries(entry.forecasts));
  if (Date.now() - entry.fetchedAt > SPA_CACHE_TTL_MS || !hasUsableData(map)) {
    delete ls[key];
    writeLS(ls);
    return null;
  }
  spaCache.set(key, { data: map, fetchedAt: entry.fetchedAt });
  return map;
}

function setCached(key: string, data: Map<string, HourlyWind[]>, fetchedAt: number) {
  spaCache.set(key, { data, fetchedAt });
  const ls = readLS();
  // Cap stored entries to avoid unbounded LS growth — keep the 6 freshest.
  const entries = Object.entries(ls).sort((a, b) => b[1].fetchedAt - a[1].fetchedAt);
  const pruned: PersistedStore = {};
  for (const [k, v] of entries.slice(0, 5)) pruned[k] = v;
  pruned[key] = { fetchedAt, forecasts: Object.fromEntries(data) };
  writeLS(pruned);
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

  // Seed from the in-memory SPA cache during render (never localStorage — that
  // read stays in the effect to avoid a hydration mismatch, since the server
  // can't see LS). The memory Map is empty on the server and on a cold client,
  // so first paint is unchanged; it's only populated on a client-side remount
  // within the tab, which is exactly the back-navigation case. Without this
  // seed, a warm remount still rendered `loading: true` for one commit before
  // the effect corrected it — enough to trip /deals' loader gate and hold the
  // page behind a 400ms min-duration spinner with all the data already in hand.
  const [forecasts, setForecasts] = useState<Map<string, HourlyWind[]> | null>(
    () => windSeedState(spotIds.length, getCachedFromMemory(idsKey)).forecasts,
  );
  const [loading, setLoading] = useState(
    () => windSeedState(spotIds.length, getCachedFromMemory(idsKey)).loading,
  );
  const [error, setError] = useState<string | null>(null);

  // Same seed, for an idsKey that changes mid-session (sport toggle, month
  // change, Load More) rather than on mount — the lazy initializers above only
  // run once. Adjusting state during render is React's supported alternative to
  // a set-state effect here: it re-renders before paint, so a warm switch never
  // commits a `loading: true` frame. Cold keys fall through to the effect.
  const [seededKey, setSeededKey] = useState(idsKey);
  if (seededKey !== idsKey) {
    const seed = windSeedState(spotIds.length, getCachedFromMemory(idsKey));
    setSeededKey(idsKey);
    setForecasts(seed.forecasts);
    setLoading(seed.loading);
    setError(null);
  }

  useEffect(() => {
    if (spotIds.length === 0) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- reset async-fetched state when the input set empties; no pure-render equivalent.
      setForecasts(null);
      setLoading(false);
      return;
    }

    // Cache hit — synchronous LS read; render data without a fetch.
    const cached = getCached(idsKey);
    if (cached) {
      setForecasts(cached);
      setLoading(false);
      return;
    }

    const signal = { cancelled: false };
    setLoading(true);
    setError(null);

    fetchWindChunks(spotIds, signal)
      .then((map) => {
        if (signal.cancelled) return;
        // Strip empty per-spot arrays: a spot with no data should read as
        // "missing" (climatology/seed fills in), not as a real zero-wind
        // forecast. All empty → treat as an outage: keep whatever is showing
        // (seed or previous data), surface the error, and cache nothing.
        const usable = new Map(
          Array.from(map.entries()).filter(([, hourly]) => hourly.length > 0),
        );
        if (usable.size === 0) {
          setError("wind_unavailable");
          return;
        }
        setCached(idsKey, usable, Date.now());
        setForecasts(usable);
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
