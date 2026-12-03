"use client";

import { useCallback, useEffect, useState } from "react";
import type { CompassDirection, Review, WaterCondition } from "@/types";

const CACHE_TTL_MS = 60_000;

interface CacheEntry {
  data: Review[];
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

function patchReview(key: string, reviewId: string, patch: Partial<Review>) {
  const hit = cache.get(key);
  if (!hit) return;
  const next = hit.data.map((r) => (r.id === reviewId ? { ...r, ...patch } : r));
  cache.set(key, { data: next, expiresAt: hit.expiresAt });
  notify(key);
}

async function fetchReviews(url: string): Promise<Review[]> {
  const res = await fetch(url, { credentials: "include" });
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(body.error ?? `HTTP ${res.status}`);
  }
  const json = await res.json();
  return (json.data ?? []) as Review[];
}

function useCachedReviews(cacheKey: string | null, url: string | null) {
  const [reviews, setReviews] = useState<Review[]>(() => {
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
      const data = await fetchReviews(url);
      cache.set(cacheKey, { data, expiresAt: Date.now() + CACHE_TTL_MS });
      setReviews(data);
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
      setReviews([]);
      return;
    }
    const hit = cache.get(cacheKey);
    if (hit && hit.expiresAt > Date.now()) {
      setReviews(hit.data);
      return;
    }
    void refetch();
  }, [cacheKey, url, refetch]);

  useEffect(() => {
    if (!cacheKey) return;
    const fn = () => {
      const hit = cache.get(cacheKey);
      // Cache miss = invalidate() just dropped this key. Refetch instead of
      // blanking state so passive listeners don't render empty until remount.
      if (hit) {
        setReviews(hit.data);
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

  return { reviews, loading, error, refetch };
}

export function useSpotReviews(spotId: string | null | undefined) {
  const key = spotId ? `spot:${spotId}` : null;
  const url = spotId ? `/api/community/reviews?spotId=${encodeURIComponent(spotId)}` : null;
  return useCachedReviews(key, url);
}

export function useRecentReviews() {
  return useCachedReviews("recent", "/api/community/reviews?recent=1");
}

export interface CreateReviewPayload {
  spot_id: string;
  rating: number;
  visit_date: string;
  title: string;
  body: string;
  avg_wind_kts?: number | null;
  wind_direction?: CompassDirection | null;
  gusty?: boolean | null;
  water_condition?: WaterCondition | null;
}

export function useCreateReview() {
  return useCallback(async (payload: CreateReviewPayload): Promise<Review> => {
    const res = await fetch("/api/community/reviews", {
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
    invalidate("recent");
    return json.data as Review;
  }, []);
}

export function useVoteReview() {
  return useCallback(
    async (review: Review): Promise<void> => {
      const optimistic: Partial<Review> = { helpfulCount: review.helpfulCount + 1 };
      const keys = [`spot:${review.spotId}`, "recent"];
      for (const k of keys) patchReview(k, review.id, optimistic);

      try {
        const res = await fetch(`/api/community/reviews/${encodeURIComponent(review.id)}/vote`, {
          method: "POST",
          credentials: "include",
        });
        if (!res.ok) {
          for (const k of keys) patchReview(k, review.id, { helpfulCount: review.helpfulCount });
          const body = await res.json().catch(() => ({}));
          throw new Error(body.error ?? `HTTP ${res.status}`);
        }
      } catch (err) {
        for (const k of keys) patchReview(k, review.id, { helpfulCount: review.helpfulCount });
        throw err;
      }
    },
    [],
  );
}
