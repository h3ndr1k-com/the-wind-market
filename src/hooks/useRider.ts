"use client";

import { useEffect, useState } from "react";
import type { PublicProfile, Review, Trip } from "@/types";

const CACHE_TTL_MS = 60_000;

interface RiderDetail {
  profile: PublicProfile;
  reviews: Review[];
  trips: Trip[];
}

const cache = new Map<string, { data: RiderDetail; expiresAt: number }>();

export function useRider(userId: string | null) {
  const cached = userId ? cache.get(userId) : undefined;
  const cacheFresh = !!cached && cached.expiresAt > Date.now();
  const [detail, setDetail] = useState<RiderDetail | null>(() =>
    cacheFresh ? cached!.data : null,
  );
  const [loading, setLoading] = useState(!cacheFresh && !!userId);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!userId) return;
    const fresh = cache.get(userId);
    if (fresh && fresh.expiresAt > Date.now()) {
      setDetail(fresh.data);
      setLoading(false);
      return;
    }
    let cancelled = false;
    (async () => {
      setLoading(true);
      setError(null);
      try {
        const res = await fetch(
          `/api/community/riders/${encodeURIComponent(userId)}`,
          { credentials: "include" },
        );
        if (!res.ok) {
          const body = await res.json().catch(() => ({}));
          throw new Error(body.error ?? `HTTP ${res.status}`);
        }
        const json = await res.json();
        const data = json.data as RiderDetail;
        cache.set(userId, { data, expiresAt: Date.now() + CACHE_TTL_MS });
        if (!cancelled) setDetail(data);
      } catch (err) {
        if (!cancelled) setError(err instanceof Error ? err.message : "fetch_failed");
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [userId]);

  return {
    profile: detail?.profile ?? null,
    reviews: detail?.reviews ?? [],
    trips: detail?.trips ?? [],
    loading,
    error,
  };
}
