"use client";

import { useCallback, useEffect, useState } from "react";
import type { Trip, TripVisibility } from "@/types";
import { useProfile } from "@/hooks/useProfile";

const CACHE_TTL_MS = 30_000;

interface CacheEntry {
  data: Trip[];
  expiresAt: number;
}

const cache = new Map<string, CacheEntry>();
const listeners = new Map<string, Set<() => void>>();

function notify(key: string) {
  const set = listeners.get(key);
  if (!set) return;
  for (const fn of set) fn();
}

function invalidate(prefix: string) {
  for (const key of Array.from(cache.keys())) {
    if (key.startsWith(prefix)) {
      cache.delete(key);
      notify(key);
    }
  }
}

async function fetchTrips(url: string): Promise<Trip[]> {
  const res = await fetch(url, { credentials: "include" });
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(body.error ?? `HTTP ${res.status}`);
  }
  const json = await res.json();
  return (json.data ?? []) as Trip[];
}

function useCachedTrips(cacheKey: string | null, url: string | null) {
  const [trips, setTrips] = useState<Trip[]>(() => {
    if (!cacheKey) return [];
    const hit = cache.get(cacheKey);
    return hit ? hit.data : [];
  });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const refetch = useCallback(async () => {
    if (!cacheKey || !url) return;
    setLoading(true);
    setError(null);
    try {
      const data = await fetchTrips(url);
      cache.set(cacheKey, { data, expiresAt: Date.now() + CACHE_TTL_MS });
      setTrips(data);
      notify(cacheKey);
    } catch (err) {
      setError(err instanceof Error ? err.message : "fetch_failed");
    } finally {
      setLoading(false);
    }
  }, [cacheKey, url]);

  useEffect(() => {
    if (!cacheKey || !url) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- serve the module cache (or empty) for a new key before any fetch.
      setTrips([]);
      return;
    }
    const hit = cache.get(cacheKey);
    if (hit && hit.expiresAt > Date.now()) {
      setTrips(hit.data);
      return;
    }
    void refetch();
  }, [cacheKey, url, refetch]);

  useEffect(() => {
    if (!cacheKey) return;
    const fn = () => {
      const hit = cache.get(cacheKey);
      // Cache miss = invalidate() just dropped this key. Refetch instead of
      // blanking state — passive listeners (e.g. RidersHereSoon next to
      // AddTripButton) otherwise render empty until a full remount.
      if (hit) {
        setTrips(hit.data);
      } else {
        void refetch();
      }
    };
    let set = listeners.get(cacheKey);
    if (!set) {
      set = new Set();
      listeners.set(cacheKey, set);
    }
    set.add(fn);
    return () => {
      set?.delete(fn);
    };
  }, [cacheKey, refetch]);

  return { trips, loading, error, refetch };
}

export function useSpotTrips(spotId: string | null | undefined) {
  const key = spotId ? `spot:${spotId}` : null;
  const url = spotId ? `/api/community/trips?spotId=${encodeURIComponent(spotId)}` : null;
  return useCachedTrips(key, url);
}

export function useMyTrips() {
  const { user } = useProfile();
  const key = user ? `me:${user.id}` : null;
  const url = user ? `/api/community/trips?userId=me` : null;
  return useCachedTrips(key, url);
}

export function useRecentTrips() {
  return useCachedTrips("recent", "/api/community/trips?recent=1");
}

export interface CreateTripPayload {
  spot_id: string;
  destination_id?: string | null;
  date_start: string;
  date_end: string;
  visibility: TripVisibility;
  note?: string | null;
}

export function useCreateTrip() {
  return useCallback(async (payload: CreateTripPayload): Promise<Trip> => {
    const res = await fetch("/api/community/trips", {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      const body = await res.json().catch(() => ({}));
      throw new Error(body.error ?? `HTTP ${res.status}`);
    }
    const json = await res.json();
    invalidate(`spot:${payload.spot_id}`);
    invalidate("me:");
    invalidate("recent");
    return json.data as Trip;
  }, []);
}

export function useDeleteTrip() {
  return useCallback(async (id: string): Promise<void> => {
    const res = await fetch(`/api/community/trips?id=${encodeURIComponent(id)}`, {
      method: "DELETE",
      credentials: "include",
    });
    if (!res.ok) {
      const body = await res.json().catch(() => ({}));
      throw new Error(body.error ?? `HTTP ${res.status}`);
    }
    invalidate("spot:");
    invalidate("me:");
    invalidate("recent");
  }, []);
}
