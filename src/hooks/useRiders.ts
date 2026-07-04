"use client";

import { useEffect, useState } from "react";
import type { Rider } from "@/types";

const CACHE_TTL_MS = 60_000;

let cached: { data: Rider[]; expiresAt: number } | null = null;

export function useRiders() {
  // Freshness, not riders.length, decides the initial loading state — a
  // fresh-but-empty cached result must render the empty state, not a skeleton
  // that nothing ever clears (the effect early-returns on fresh cache).
  const cacheFresh = cached !== null && cached.expiresAt > Date.now();
  const [riders, setRiders] = useState<Rider[]>(() => (cacheFresh ? cached!.data : []));
  const [loading, setLoading] = useState(!cacheFresh);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (cached && cached.expiresAt > Date.now()) return;
    let cancelled = false;
    (async () => {
      setLoading(true);
      setError(null);
      try {
        const res = await fetch("/api/community/riders", { credentials: "include" });
        if (!res.ok) {
          const body = await res.json().catch(() => ({}));
          throw new Error(body.error ?? `HTTP ${res.status}`);
        }
        const json = await res.json();
        const data = (json.data ?? []) as Rider[];
        cached = { data, expiresAt: Date.now() + CACHE_TTL_MS };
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
  }, []);

  return { riders, loading, error };
}
