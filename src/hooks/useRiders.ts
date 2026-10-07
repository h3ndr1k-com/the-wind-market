"use client";

import { useEffect, useState } from "react";
import type { Rider } from "@/types";

const CACHE_TTL_MS = 60_000;

type CacheKey = "full" | "compact";

const cache: Record<CacheKey, { data: Rider[]; expiresAt: number } | null> = {
  full: null,
  compact: null,
};

export function useRiders(options?: { compact?: boolean }) {
  const compact = options?.compact === true;
  const key: CacheKey = compact ? "compact" : "full";
  // Freshness, not riders.length, decides the initial loading state — a
  // fresh-but-empty cached result must render the empty state, not a skeleton
  // that nothing ever clears (the effect early-returns on fresh cache).
  const hit = cache[key];
  const cacheFresh = hit !== null && hit.expiresAt > Date.now();
  const [riders, setRiders] = useState<Rider[]>(() => (cacheFresh ? hit!.data : []));
  const [loading, setLoading] = useState(!cacheFresh);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const existing = cache[key];
    if (existing && existing.expiresAt > Date.now()) {
      setRiders(existing.data);
      setLoading(false);
      setError(null);
      return;
    }
    let cancelled = false;
    (async () => {
      setLoading(true);
      setError(null);
      try {
        const url = compact
          ? "/api/community/riders?compact=1"
          : "/api/community/riders";
        const res = await fetch(url, { credentials: "include" });
        if (!res.ok) {
          const body = await res.json().catch(() => ({}));
          throw new Error(body.error ?? `HTTP ${res.status}`);
        }
        const json = await res.json();
        const data = (json.data ?? []) as Rider[];
        cache[key] = { data, expiresAt: Date.now() + CACHE_TTL_MS };
        if (!cancelled) setRiders(data);
      } catch (err) {
        if (!cancelled) setError(err instanceof Error ? err.message : "fetch_failed");
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [compact, key]);

  return { riders, loading, error };
}
