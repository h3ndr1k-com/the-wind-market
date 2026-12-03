"use client";

import { useEffect, useState } from "react";
import type { Rider } from "@/types";

const CACHE_TTL_MS = 60_000;

type CacheKey = "full" | "compact";

const cache: Record<CacheKey, { data: Rider[]; expiresAt: number } | null> = {
  full: null,
  compact: null,
};

function freshRiders(key: CacheKey): Rider[] | null {
  const hit = cache[key];
  return hit !== null && hit.expiresAt > Date.now() ? hit.data : null;
}

export function useRiders(options?: { compact?: boolean }) {
  const compact = options?.compact === true;
  const key: CacheKey = compact ? "compact" : "full";
  // Freshness, not riders.length, decides the initial loading state — a
  // fresh-but-empty cached result must render the empty state, not a skeleton
  // that nothing ever clears (the effect early-returns on fresh cache).
  // Read the clock in lazy initializers, not during every render (purity).
  const [riders, setRiders] = useState<Rider[]>(() => freshRiders(key) ?? []);
  const [loading, setLoading] = useState(() => freshRiders(key) === null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const existing = cache[key];
    if (existing && existing.expiresAt > Date.now()) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- serve the module cache before any fetch.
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
