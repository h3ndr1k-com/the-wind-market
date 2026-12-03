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

function freshRider(userId: string | null): RiderDetail | null {
  const hit = userId ? cache.get(userId) : undefined;
  return hit && hit.expiresAt > Date.now() ? hit.data : null;
}

export function useRider(userId: string | null) {
  // Read the clock in lazy initializers, not during every render (purity).
  const [detail, setDetail] = useState<RiderDetail | null>(() => freshRider(userId));
  const [loading, setLoading] = useState(() => !!userId && freshRider(userId) === null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!userId) return;
    const fresh = cache.get(userId);
    if (fresh && fresh.expiresAt > Date.now()) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- serve the module cache for a new rider id before any fetch.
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
