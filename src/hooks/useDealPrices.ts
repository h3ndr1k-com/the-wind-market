"use client";

// Batch deal-price hook. Calls /api/flights/deal-prices (the stable deal-engine
// path) for a set of destination airports and returns a Map<destIata, RoutePrice>.
// A module-level SPA cache (10-min TTL) survives client navigation so repeat
// views of the same origin+dates+dest don't re-fetch — this is what makes the
// displayed price STABLE across back/forth navigation (the old useFlightPricesBatch
// re-hit live Duffel and flickered).

import { useEffect, useRef, useState } from "react";
import type { RoutePrice } from "@/lib/pricing";

export interface DealPricesInput {
  origin: string | null;
  dests: string[]; // dest IATAs (uniqued internally)
  depart: string | null;
  returnDate?: string | null;
  // Homepage/spot-page prices are directional estimates, not checkout quotes.
  // Keeping a successful quote for a week greatly reduces fallback-only cards.
  cacheDays?: number;
}

const SPA_TTL_MS = 10 * 60 * 1000;
// Reveal deadline: if the price batch hasn't returned in this long (a stalled
// Duffel leg on a cold route), report `settled` anyway so a consumer holding
// its UI behind the batch reveals whatever priced instead of hanging forever.
const SETTLE_DEADLINE_MS = 12 * 1000;
const spaCache = new Map<string, { value: RoutePrice; cachedAt: number }>();

function cacheKey(origin: string, depart: string, ret: string | null, dest: string): string {
  return `${origin}|${depart}|${ret ?? ""}|${dest}`.toUpperCase();
}

export function useDealPrices({ origin, dests, depart, returnDate, cacheDays }: DealPricesInput): {
  prices: Map<string, RoutePrice>;
  loading: boolean;
  // True once the CURRENT input signature has resolved (batch returned, all
  // cache hits, deadline, or nothing to fetch). Consumers that hold their UI
  // behind the batch should gate on this, not `loading`: `loading` starts
  // false and only flips true inside the effect, so it can't distinguish
  // "nothing pending" from "about to fetch". `settled` also carries the
  // signature, so a stale-origin `prices` map from the previous request never
  // reads as ready.
  settled: boolean;
} {
  const [prices, setPrices] = useState<Map<string, RoutePrice>>(new Map());
  const [loading, setLoading] = useState(false);
  // The signature whose results `prices`/`loading` reflect. Compared against
  // the current render's signature to expose `settled`.
  const [settledSig, setSettledSig] = useState<string | null>(null);
  // Tracks the latest request so a slow in-flight response can't overwrite a
  // newer one.
  const reqIdRef = useRef(0);

  const ret = returnDate ?? null;
  const uniqueDests = [...new Set(dests.map((d) => d.toUpperCase()))].sort();
  const signature = `${origin ?? ""}|${depart ?? ""}|${ret ?? ""}|${cacheDays ?? ""}|${uniqueDests.join(",")}`;

  useEffect(() => {
    if (!origin || !depart || uniqueDests.length === 0) {
      reqIdRef.current++;
      // eslint-disable-next-line react-hooks/set-state-in-effect -- reset the result when the route inputs go missing; deriving it instead would briefly show the previous route's fares when inputs return.
      setPrices(new Map());
      setLoading(false);
      setSettledSig(signature);
      return;
    }

    const reqId = ++reqIdRef.current;
    const next = new Map<string, RoutePrice>();
    const misses: string[] = [];
    for (const dest of uniqueDests) {
      const hit = spaCache.get(cacheKey(origin, depart, ret, dest));
      if (hit && Date.now() - hit.cachedAt < SPA_TTL_MS) next.set(dest, hit.value);
      else misses.push(dest);
    }
    // Show cache hits immediately.
    setPrices(new Map(next));

    if (misses.length === 0) {
      setLoading(false);
      setSettledSig(signature);
      return;
    }

    setLoading(true);
    const controller = new AbortController();
    // Deadline so a stalled leg can't pin the consumer's loader open forever.
    const deadline = setTimeout(() => {
      if (reqId === reqIdRef.current) {
        setLoading(false);
        setSettledSig(signature);
      }
    }, SETTLE_DEADLINE_MS);
    (async () => {
      try {
        const res = await fetch("/api/flights/deal-prices", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            origin,
            depart,
            return: ret ?? undefined,
            dests: misses,
            cacheDays,
          }),
          signal: controller.signal,
        });
        if (!res.ok) return;
        const json = (await res.json()) as { prices?: Record<string, RoutePrice> };
        if (reqId !== reqIdRef.current) return; // a newer request superseded us
        const merged = new Map(next);
        for (const [dest, p] of Object.entries(json.prices ?? {})) {
          merged.set(dest, p);
          spaCache.set(cacheKey(origin, depart, ret, dest), { value: p, cachedAt: Date.now() });
        }
        setPrices(merged);
      } catch {
        // aborted or network error — leave cache hits in place, no throw.
      } finally {
        if (reqId === reqIdRef.current) {
          setLoading(false);
          setSettledSig(signature);
        }
      }
    })();

    return () => {
      clearTimeout(deadline);
      controller.abort();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- signature collapses the inputs into one stable key.
  }, [signature]);

  // Not-yet-settled for the current signature (initial render, or the render
  // right after inputs change and before the effect commits) reads as pending,
  // so a consumer never reveals a stale-origin `prices` map.
  const settled = settledSig === signature;

  return { prices, loading, settled };
}
