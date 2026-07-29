"use client";

import { useEffect, useRef, useState } from "react";
import { FlightPrice } from "@/types";
import { useCurrency } from "@/hooks/useCurrency";
import { clientRouteKey, type RouteKeyParts } from "@/lib/route-key";
import { mapPriceResponse } from "@/lib/flight-price-response";

export interface PriceRoute {
  origin: string;
  destination: string;
  depart: string;
  returnDate?: string | null;
  adults?: number;
  currency?: string;
  // Max Stops preference: 0=nonstop, 1, 2, or null/undefined=any. Folded into
  // the result-map key so a nonstop request doesn't read a ≤1-stop row.
  maxStops?: number | null;
  // Wind-order priority for the bounded live-fallback budget. Batch/cache
  // reads cover the wider comparison set; only the highest-priority misses
  // are allowed to consume live provider searches.
  livePriority?: number;
}

// Result-map key. Includes returnDate + adults (+ currency/maxStops when set)
// so two routes that share origin/destination/depart but differ on the trip
// window, passenger count, or stops tier don't collide and overwrite each
// other's price. Format lives in lib/route-key.ts, shared with the batch
// endpoint's response builder.
export function routeKey(r: RouteKeyParts): string {
  return clientRouteKey(r);
}

// Origins for which a background warm has already been triggered this session.
// Module-level so it persists across SPA navigation — no point re-firing if
// the user bounces off /deals and comes back within the same tab session.
const warmTriggered = new Set<string>();

// Module-level SPA cache — survives client-side navigation within the same tab.
// Without this, every /deals visit re-fetches the same ~30 routes (cards "flick
// through" while the batch worker pool drains). 10min TTL matches the server
// L1 cache window — if it's stale here, the server L2 will still serve it.
//
// Key includes currency + return + adults because all of those flip the price.
const SPA_PRICE_TTL_MS = 10 * 60 * 1000;
const spaPriceCache = new Map<string, { value: FlightPrice | null; cachedAt: number }>();

function spaCacheKey(r: PriceRoute, currency: string, maxStops?: number | null): string {
  return clientRouteKey({ ...r, currency: r.currency ?? currency, maxStops });
}

function readSpaCache(key: string): FlightPrice | null | undefined {
  const entry = spaPriceCache.get(key);
  if (!entry) return undefined;
  if (Date.now() - entry.cachedAt > SPA_PRICE_TTL_MS) {
    spaPriceCache.delete(key);
    return undefined;
  }
  return entry.value;
}

function writeSpaCache(key: string, value: FlightPrice) {
  spaPriceCache.set(key, { value, cachedAt: Date.now() });
}

// A null can mean genuine no inventory, but it can also be a network error,
// rate limit, or an incomplete fast lookup. The SPA cache does not carry the
// server's reason, so persisting null here turns a temporary failure into an
// authoritative result for ten minutes and prevents a remount from retrying.
// Successful quotes are safe to reuse; unavailable routes can rely on the
// server's reason-aware negative cache instead.
export function shouldPersistSpaPrice(value: FlightPrice | null): value is FlightPrice {
  return value !== null;
}

export function splitLiveFallbacks<T extends { livePriority?: number }>(
  routes: T[],
  maxLiveFallbacks: number,
): { live: T[]; deferred: T[] } {
  const prioritized = [...routes].sort(
    (a, b) => (a.livePriority ?? Number.MAX_SAFE_INTEGER) -
      (b.livePriority ?? Number.MAX_SAFE_INTEGER),
  );
  const budget = Number.isFinite(maxLiveFallbacks)
    ? Math.max(0, Math.floor(maxLiveFallbacks))
    : prioritized.length;
  const live: T[] = [];
  const deferred: T[] = [];
  prioritized.forEach((route, index) => {
    // livePriority is the route's stable position in the original cohort.
    // Comparing it with the cursor makes 10→13 release exactly priorities
    // 10–12. Slicing the remaining misses by 13 incorrectly released thirteen
    // NEW routes on the second wave and recreated the provider burst.
    const admitted = route.livePriority != null
      ? route.livePriority < budget
      : index < budget;
    (admitted ? live : deferred).push(route);
  });
  return { live, deferred };
}

interface UseFlightPricesBatchResult {
  prices: Map<string, FlightPrice | null>;
  // Skyscanner fallback link for routes that resolved to null (no bookable
  // Duffel price) — additive, not merged into `prices`, so existing consumers
  // that only destructure `prices` are unaffected. Only populated by the
  // per-route fallback (the only path that ever receives a deepLinkUrl); a
  // route resolved from the batch L2 read is always a real price, never null.
  deepLinks: Map<string, string | null>;
  loading: boolean;
  // True once the CURRENT routes-set's full pipeline (batch → fallback pool →
  // bounded retry pass) has completed. Unlike `loading`, never false-positive
  // during the pre-retry delay.
  settled: boolean;
}

export function useFlightPricesBatch(
  routes: PriceRoute[],
  maxStops?: number | null,
  maxLiveFallbacks: number = Number.POSITIVE_INFINITY,
): UseFlightPricesBatchResult {
  const { currency: resolvedCurrency } = useCurrency();

  // Tier-aware key helpers — fold the batch-level maxStops into every result-
  // map / SPA-cache key so a nonstop request can't read a ≤1-stop row.
  const rk = (r: PriceRoute) => routeKey({ ...r, maxStops });
  const sck = (r: PriceRoute) => spaCacheKey(r, resolvedCurrency, maxStops);

  // Seed initial state from the SPA cache so re-navigating to /deals shows
  // cards instantly with no loader flicker. Only seeds keys present in the
  // requested route set so the map stays bounded.
  const seedFromCache = (): Map<string, FlightPrice | null> => {
    const m = new Map<string, FlightPrice | null>();
    for (const r of routes) {
      const cached = readSpaCache(sck(r));
      if (cached !== undefined) m.set(rk(r), cached);
    }
    return m;
  };

  const [prices, setPrices] = useState<Map<string, FlightPrice | null>>(seedFromCache);
  const [deepLinks, setDeepLinks] = useState<Map<string, string | null>>(new Map());
  const deepLinksRef = useRef<Map<string, string | null>>(deepLinks);
  const [pending, setPending] = useState(0);
  // Sig of the last routes-set whose FULL pipeline (batch → fallback pool →
  // bounded retry pass) ran to completion. `settled` is the only signal that
  // survives the retry-pass delay — `loading`/key-presence both look "done"
  // during it. Sig-keyed so a routes change flips it false automatically.
  const [settledSig, setSettledSig] = useState<string | null>(null);
  const lastKeyRef = useRef<string>("");
  // Mirror of `prices` accessible inside effects/workers without re-running on
  // every Map mutation. Used to dedupe the queue against already-resolved
  // routes when sig changes mid-flight (e.g. windValue sort shuffling as
  // prices stream in).
  const pricesRef = useRef<Map<string, FlightPrice | null>>(prices);
  // Routes that have a fetch in flight right now. Prevents the new batch from
  // re-queuing a route the old (cancelled-but-still-resolving) batch is
  // already working on.
  const inFlightRef = useRef<Set<string>>(new Set());
  // Keys committed as null solely because a batch-only candidate missed. If a
  // later Load More wave promotes one to live fallback, it must be eligible to
  // queue despite the null already present in pricesRef.
  const batchOnlyMissesRef = useRef<Set<string>>(new Set());

  // The routes array changes identity on every render. Build a stable key
  // from the routes contents so we only refetch when something material
  // actually changed. resolvedCurrency is folded in so the sig flips when
  // the user picks a new currency in Profile > Preferences.
  const sig =
    `${maxStops ?? ""}#${maxLiveFallbacks}#` +
    routes
      .map((r) => `${r.origin}|${r.destination}|${r.depart}|${r.returnDate ?? ""}|${r.adults ?? 1}|${r.currency ?? resolvedCurrency}|${r.livePriority ?? ""}`)
      .join(",");

  useEffect(() => {
    if (sig === lastKeyRef.current) return;
    lastKeyRef.current = sig;

    if (!routes.length) {
      setPrices(new Map());
      pricesRef.current = new Map();
      setDeepLinks(new Map());
      deepLinksRef.current = new Map();
      setPending(0);
      setSettledSig(sig);
      return;
    }

    // Dedupe against already-resolved routes (pricesRef), in-flight fetches
    // (inFlightRef), and the SPA cache (cross-navigation). The SPA hit is
    // also written back to pricesRef so the UI can render immediately.
    const queue: PriceRoute[] = [];
    for (const r of routes) {
      const k = rk(r);
      const promotedBatchMiss = batchOnlyMissesRef.current.has(k);
      if ((!promotedBatchMiss && pricesRef.current.has(k)) || inFlightRef.current.has(k)) continue;
      if (promotedBatchMiss) batchOnlyMissesRef.current.delete(k);

      const cached = readSpaCache(sck(r));
      if (cached !== undefined) {
        const next = new Map(pricesRef.current);
        next.set(k, cached);
        pricesRef.current = next;
        // Schedule a single setPrices below after the loop completes.
        continue;
      }
      queue.push(r);
    }
    // Flush any SPA-cache reads into React state in one go.
    if (pricesRef.current !== prices) setPrices(pricesRef.current);

    if (queue.length === 0) {
      setPending(inFlightRef.current.size);
      // Every route already resolved (SPA cache / pricesRef): this routes-set
      // is final. With fetches still in flight from a superseded run, their
      // commits land independently — consumers gate on loading for those.
      if (inFlightRef.current.size === 0) setSettledSig(sig);
      return;
    }

    let cancelled = false;
    // Absolute, not additive: a cancelled run's unclaimed routes (and a retry
    // bump interrupted mid-delay) never decrement, so accumulating here would
    // ratchet `pending` upward across sig changes and stick `loading` true.
    // True outstanding work right now = superseded runs' in-flight fetches
    // (each decrements in its finally) + this run's queue.
    setPending(inFlightRef.current.size + queue.length);

    // Concurrency-limited worker pool. 6 workers balances L2-cache hits
    // (instant) against fresh Duffel calls under their burst threshold.
    const CONCURRENCY = 6;
    // Pause before the single retry pass — long enough for Duffel's throttle
    // window to breathe, short enough that cards fill in while the user is
    // still looking at the page. (Server-side 45s rate_limited negative-cache
    // entries are bypassed via retry=1, so 4s is genuinely enough.)
    const RETRY_PASS_DELAY_MS = 4000;

    // commit() updates pricesRef SYNCHRONOUSLY before scheduling the React
    // re-render. Without this, the ref lagged behind during sig storms —
    // the next effect's dedup filter saw the old map and re-queued routes
    // whose setPrices was still in React's update queue. Symptom on /deals:
    // AUA fetched 5x in 20s.
    // deepLink is only ever passed alongside a null price (see processRoute) —
    // omitted (undefined) for successful prices and for the two paths that
    // never see a server response (missing-field early-out, network catch),
    // where we genuinely have nothing to offer.
    const commit = (
      key: string,
      value: FlightPrice | null,
      route: PriceRoute,
      deepLink?: string | null,
    ) => {
      const next = new Map(pricesRef.current);
      next.set(key, value);
      pricesRef.current = next;
      setPrices(next);
      // Persist successful fares so back-navigation is instant. Never persist
      // a reason-less null: it may be a transient failure and would suppress
      // the next route lookup entirely.
      if (shouldPersistSpaPrice(value)) writeSpaCache(sck(route), value);
      if (deepLink !== undefined) {
        const nextLinks = new Map(deepLinksRef.current);
        nextLinks.set(key, deepLink);
        deepLinksRef.current = nextLinks;
        setDeepLinks(nextLinks);
      }
    };

    // ── Phase 1: batch L2 read ───────────────────────────────────────────
    // One POST resolves every route the daily warm-prices cron has cached.
    // The fallback per-route fan-out only runs for L2 misses below.
    const batchFallbackQueue: PriceRoute[] = [];
    // The server caps routes[] at 100 per request. /deals routinely builds far
    // more than that (top destinations × daily candidate days), so a single
    // POST 400'd — and the catch dumped EVERY route to the live per-route
    // fallback, so the L2 cache was never read and the whole page cascaded into
    // Duffel calls ("Find on Skyscanner" everywhere). Chunk to stay under the
    // cap; a failed chunk only falls back its own routes, not the whole page.
    const BATCH_CHUNK = 100;
    const chunks: PriceRoute[][] = [];
    for (let start = 0; start < queue.length; start += BATCH_CHUNK) {
      chunks.push(queue.slice(start, start + BATCH_CHUNK));
    }
    // Chunks fire in parallel — each is a single fast L2 read, so there's no
    // reason to serialize them behind one another (a 300-route page would
    // otherwise wait through 3 sequential round-trips before any card resolves).
    // Each chunk's hit/miss loop runs synchronously once its response lands, so
    // the concurrent commits never interleave on pricesRef.
    const fetchChunk = async (chunk: PriceRoute[]) => {
      if (cancelled) return;
      try {
        const res = await fetch("/api/flights/prices/batch", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            routes: chunk.map((r) => ({
              origin: r.origin.toUpperCase(),
              destination: r.destination.toUpperCase(),
              depart: r.depart,
              returnDate: r.returnDate ?? undefined,
              adults: r.adults ?? 1,
            })),
            currency: resolvedCurrency,
            ...(maxStops != null ? { maxStops } : {}),
          }),
        });
        if (!res.ok) throw new Error(`batch ${res.status}`);
        const json = (await res.json()) as {
          prices: Record<string, FlightPrice | null>;
        };
        for (const r of chunk) {
          if (cancelled) break;
          const ck = rk(r);
          const hit = json.prices[ck];
          if (hit) {
            commit(ck, hit, r);
            setPending((n) => Math.max(0, n - 1));
          } else {
            batchFallbackQueue.push(r);
          }
        }
      } catch {
        // This chunk failed — only its routes fall back to per-route.
        for (const r of chunk) batchFallbackQueue.push(r);
      }
    };
    const runBatch = async () => {
      await Promise.all(chunks.map(fetchChunk));
    };

    // Returns true when the route settled null for a retryable reason (our
    // 429, a 503 flight_api_unavailable from 429-exhaustion/upstream 5xx, or
    // an L1 rate_limited/api_error negative-cache hit) — NEVER for a genuine
    // no_results. Feeds the single bounded retry pass below.
    const processRoute = async (r: PriceRoute, isRetry = false): Promise<boolean> => {
      const key = rk(r);
      inFlightRef.current.add(key);
      try {
        if (!r.origin || !r.destination || !r.depart) {
          commit(key, null, r);
          return false;
        }
        const url = new URL("/api/flights/price", window.location.origin);
        url.searchParams.set("origin", r.origin.toUpperCase());
        url.searchParams.set("destination", r.destination.toUpperCase());
        url.searchParams.set("depart", r.depart);
        if (r.returnDate) url.searchParams.set("return", r.returnDate);
        url.searchParams.set("adults", String(r.adults ?? 1));
        url.searchParams.set("currency", r.currency ?? resolvedCurrency);
        if (maxStops != null) url.searchParams.set("max_stops", String(maxStops));
        // These per-route calls ARE the cold cascade — fast mode keeps the
        // retry budget tight and only split-checks an obvious sparse-quote
        // outlier. retry=1 tells the server to bypass its 45s rate_limited
        // negative-cache entry so the retry pass actually reaches Duffel.
        url.searchParams.set("fast", "1");
        if (isRetry) url.searchParams.set("retry", "1");

        const res = await fetch(url.toString());
        const json = await res.json();

        // Always commit the resolved price, even if `cancelled` is true.
        // The network call already happened; dropping the result would force
        // the next sig change to re-fetch — root cause of the rate-limit
        // cascade on /deals.
        let price: FlightPrice | null = null;
        let fallbackDeepLink: string | null = null;
        let retryable = false;
        if (res.ok && json.amount != null) {
          price = mapPriceResponse(json, !!r.returnDate);
        } else if (res.ok) {
          // No bookable price — the server still gives us a Skyscanner deep
          // link for most reasons (no_results, too_far_out, no_source); only
          // api_error withholds it (transient, better to retry than offer a
          // stale fallback). See src/app/api/flights/price/route.ts.
          fallbackDeepLink = json.deepLinkUrl ?? null;
          // L1 negative-cache echoes of a throttle/transient failure are worth
          // one more shot; no_results/too_far_out/no_source are final.
          retryable = json.reason === "rate_limited" || json.reason === "api_error";
        } else {
          // 503 = flight_api_unavailable (Duffel retries exhausted — usually
          // 429s on a cold burst); 429 = our own per-IP limiter. Both transient.
          retryable = res.status === 503 || res.status === 429;
        }
        commit(key, price, r, fallbackDeepLink);
        return retryable && price === null;
      } catch {
        // Network failures are transient. Commit null so this attempt settles,
        // then send the route through the same single bounded retry pass used
        // for 429/503 responses.
        commit(key, null, r);
        return true;
      } finally {
        inFlightRef.current.delete(key);
        setPending((n) => Math.max(0, n - 1));
      }
    };

    // Phase 1 (batch) → then Phase 2 (per-route fallback for misses only).
    // The batch resolves the common path with a single HTTP roundtrip; the
    // worker pool only runs for L2 misses.
    (async () => {
      await runBatch();
      if (cancelled) return;

      const totalBatchMisses = batchFallbackQueue.length;

      // Spend the live-provider budget on the highest-wind misses across the
      // WHOLE comparison set. Previously it was tied to the first ten routes,
      // wasting most of the budget when those routes were cache hits while
      // deeper, windier backfill candidates stayed unpriced.
      const split = splitLiveFallbacks(batchFallbackQueue, maxLiveFallbacks);
      batchFallbackQueue.length = 0;
      batchFallbackQueue.push(...split.live);
      const { deferred } = split;
      for (const r of deferred) {
        const key = rk(r);
        batchOnlyMissesRef.current.add(key);
        commit(key, null, r);
        setPending((n) => Math.max(0, n - 1));
      }

      // If every route missed (cold origin), kick off a background warm so the
      // *next* /deals visit hits L2. Fire-and-forget — don't block the
      // fallback pool. The warm endpoint guards against duplicate runs with a
      // 23h recency check; the module-level Set prevents re-firing within the
      // same browser tab session.
      const coldOrigin = queue[0]?.origin?.toUpperCase();
      if (
        coldOrigin &&
        totalBatchMisses === queue.length &&
        queue.length > 0 &&
        !warmTriggered.has(coldOrigin)
      ) {
        warmTriggered.add(coldOrigin);
        fetch("/api/flights/warm-origin", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ origin: coldOrigin }),
        }).catch(() => {});
      }

      // Breadth-first over destinations: price the FIRST window of every
      // destination before any destination's second window. When Duffel
      // throttles mid-burst (observed budget ≈ 10-15 searches/min), the
      // successes that land before the 429 wall then cover ~every destination
      // card instead of 3 windows × 3-4 destinations. Measured on a cold DUB
      // burst: sequential order priced 4/10 destinations before throttling;
      // the same success count interleaved covers 10/10.
      const byDest = new Map<string, PriceRoute[]>();
      for (const r of batchFallbackQueue) {
        const d = r.destination.toUpperCase();
        const list = byDest.get(d);
        if (list) list.push(r);
        else byDest.set(d, [r]);
      }
      const interleaved: PriceRoute[] = [];
      for (let i = 0; interleaved.length < batchFallbackQueue.length; i++) {
        for (const list of byDest.values()) {
          if (list[i]) interleaved.push(list[i]);
        }
      }
      batchFallbackQueue.length = 0;
      batchFallbackQueue.push(...interleaved);

      // ── Phase 2: per-route fallback pool ─────────────────────────────────
      // Routes that settle null for a transient reason (429/503/negative-cache
      // echo) collect into retryQueue for ONE bounded retry pass — after the
      // whole pool settles, wait ~4s for Duffel's throttle window to clear,
      // then re-fetch just those routes (fast=1&retry=1) through the same
      // pool. No loops beyond that single pass; genuine no_results never retry.
      const retryQueue: PriceRoute[] = [];
      const workers: Promise<void>[] = [];
      for (
        let i = 0;
        i < Math.min(CONCURRENCY, batchFallbackQueue.length);
        i++
      ) {
        workers.push(
          (async () => {
            while (!cancelled) {
              const r = batchFallbackQueue.shift();
              if (!r) return;
              const retryable = await processRoute(r);
              if (retryable) retryQueue.push(r);
            }
          })(),
        );
      }
      await Promise.all(workers);
      if (cancelled) return;
      if (retryQueue.length === 0) {
        setSettledSig(sig);
        return;
      }

      // Bump pending BEFORE the delay: `loading` must stay true across the
      // pause or the page's reveal gate sees a settled-looking lull (all keys
      // committed, pending 0) and opens mid-retry.
      setPending((n) => n + retryQueue.length);
      await new Promise((resolve) => setTimeout(resolve, RETRY_PASS_DELAY_MS));
      if (cancelled) return;

      const retryWorkers: Promise<void>[] = [];
      for (let i = 0; i < Math.min(CONCURRENCY, retryQueue.length); i++) {
        retryWorkers.push(
          (async () => {
            while (!cancelled) {
              const r = retryQueue.shift();
              if (!r) return;
              await processRoute(r, true);
            }
          })(),
        );
      }
      await Promise.all(retryWorkers);
      if (!cancelled) setSettledSig(sig);
    })();

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sig]);

  return { prices, deepLinks, loading: pending > 0, settled: settledSig === sig };
}
