"use client";

import { useEffect, useRef, useState } from "react";
import { FlightPrice } from "@/types";
import { useCurrency } from "@/hooks/useCurrency";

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
}

// Result-map key. Includes returnDate + adults (+ currency/maxStops when set)
// so two routes that share origin/destination/depart but differ on the trip
// window, passenger count, or stops tier don't collide and overwrite each
// other's price. Three stops tiers: null/undefined = uncapped (bare key),
// 0 = nonstop (":NS"), 1/2 = explicit cap (":CAP1"/":CAP2"). Must stay in
// sync with flight-api.ts's cacheKeySuffix and flight-cache.ts's routeKey.
export function routeKey(
  r: Pick<PriceRoute, "origin" | "destination" | "depart"> &
    Partial<Pick<PriceRoute, "returnDate" | "adults" | "currency" | "maxStops">>,
): string {
  const base = [
    r.origin.toUpperCase(),
    r.destination.toUpperCase(),
    r.depart,
    r.returnDate ?? "",
    r.adults ?? 1,
    (r.currency ?? "").toUpperCase(),
  ].join(":");
  if (r.maxStops === 0) return `${base}:NS`;
  if (r.maxStops === 1 || r.maxStops === 2) return `${base}:CAP${r.maxStops}`;
  return base;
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
  const base = [
    r.origin.toUpperCase(),
    r.destination.toUpperCase(),
    r.depart,
    r.returnDate ?? "",
    r.adults ?? 1,
    (r.currency ?? currency).toUpperCase(),
  ].join("|");
  if (maxStops === 0) return `${base}|NS`;
  if (maxStops === 1 || maxStops === 2) return `${base}|CAP${maxStops}`;
  return base;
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

function writeSpaCache(key: string, value: FlightPrice | null) {
  spaPriceCache.set(key, { value, cachedAt: Date.now() });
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
}

export function useFlightPricesBatch(
  routes: PriceRoute[],
  maxStops?: number | null,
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

  // The routes array changes identity on every render. Build a stable key
  // from the routes contents so we only refetch when something material
  // actually changed. resolvedCurrency is folded in so the sig flips when
  // the user picks a new currency in Profile > Preferences.
  const sig =
    `${maxStops ?? ""}#` +
    routes
      .map((r) => `${r.origin}|${r.destination}|${r.depart}|${r.returnDate ?? ""}|${r.adults ?? 1}|${r.currency ?? resolvedCurrency}`)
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
      return;
    }

    // Dedupe against already-resolved routes (pricesRef), in-flight fetches
    // (inFlightRef), and the SPA cache (cross-navigation). The SPA hit is
    // also written back to pricesRef so the UI can render immediately.
    const queue: PriceRoute[] = [];
    for (const r of routes) {
      const k = rk(r);
      if (pricesRef.current.has(k) || inFlightRef.current.has(k)) continue;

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
      return;
    }

    let cancelled = false;
    setPending((n) => n + queue.length);

    // Concurrency-limited worker pool. 6 workers balances L2-cache hits
    // (instant) against fresh Duffel calls under their burst threshold.
    const CONCURRENCY = 6;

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
      // Persist into the module-level cache so back-navigation is instant.
      writeSpaCache(sck(route), value);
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

    const processRoute = async (r: PriceRoute) => {
      const key = rk(r);
      inFlightRef.current.add(key);
      try {
        if (!r.origin || !r.destination || !r.depart) {
          commit(key, null, r);
          return;
        }
        const url = new URL("/api/flights/price", window.location.origin);
        url.searchParams.set("origin", r.origin.toUpperCase());
        url.searchParams.set("destination", r.destination.toUpperCase());
        url.searchParams.set("depart", r.depart);
        if (r.returnDate) url.searchParams.set("return", r.returnDate);
        url.searchParams.set("adults", String(r.adults ?? 1));
        url.searchParams.set("currency", r.currency ?? resolvedCurrency);
        if (maxStops != null) url.searchParams.set("max_stops", String(maxStops));

        const res = await fetch(url.toString());
        const json = await res.json();

        // Always commit the resolved price, even if `cancelled` is true.
        // The network call already happened; dropping the result would force
        // the next sig change to re-fetch — root cause of the rate-limit
        // cascade on /deals.
        let price: FlightPrice | null = null;
        let fallbackDeepLink: string | null = null;
        if (res.ok && json.amount != null) {
          price = {
            amount: String(json.amount),
            currency: json.currency,
            isRoundTrip: !!r.returnDate,
            deepLinkUrl: json.deepLinkUrl ?? "",
            flightOfferId: json.flightOfferId ?? "",
            lastTicketingDate: json.lastTicketingDate ?? null,
            isSplit: json.isSplit,
            isMock: json.reason === "mock",
            outboundStops: json.outboundStops,
            returnStops: json.returnStops,
            stopsExceedFilter: json.stopsExceedFilter,
            outboundDurationMin: json.outboundDurationMin,
            outboundDepartTime: json.outboundDepartTime,
            carrier: json.carrier,
            carrierIata: json.carrierIata,
            median90d: json.median90d ?? null,
            sampleCount: json.sampleCount ?? 0,
            isDeal: !!json.isDeal,
            discountPct: json.discountPct ?? 0,
          };
        } else if (res.ok) {
          // No bookable price — the server still gives us a Skyscanner deep
          // link for most reasons (no_results, too_far_out, no_source); only
          // api_error withholds it (transient, better to retry than offer a
          // stale fallback). See src/app/api/flights/price/route.ts.
          fallbackDeepLink = json.deepLinkUrl ?? null;
        }
        commit(key, price, r, fallbackDeepLink);
      } catch {
        commit(key, null, r);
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

      // If every route missed (cold origin), kick off a background warm so the
      // *next* /deals visit hits L2. Fire-and-forget — don't block the
      // fallback pool. The warm endpoint guards against duplicate runs with a
      // 23h recency check; the module-level Set prevents re-firing within the
      // same browser tab session.
      const coldOrigin = queue[0]?.origin?.toUpperCase();
      if (
        coldOrigin &&
        batchFallbackQueue.length === queue.length &&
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

      for (
        let i = 0;
        i < Math.min(CONCURRENCY, batchFallbackQueue.length);
        i++
      ) {
        (async () => {
          while (!cancelled) {
            const r = batchFallbackQueue.shift();
            if (!r) return;
            await processRoute(r);
          }
        })();
      }
    })();

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sig]);

  return { prices, deepLinks, loading: pending > 0 };
}
