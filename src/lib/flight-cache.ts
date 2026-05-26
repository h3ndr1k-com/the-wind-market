// src/lib/flight-cache.ts
// SERVER-ONLY. L2 persistent cache for Duffel flight prices, backed by
// Supabase. The in-memory cache in flight-api.ts is L1 (per-instance, fast
// but lost on cold start). This module persists prices for 24h so subsequent
// cold-started serverless instances skip the Duffel hit.
//
// Public API (also consumed by the cron pre-warm endpoint):
//   - routeKey(r)         → stable cache key string
//   - getCachedPrice(r)   → FlightPrice | null  (null = miss or expired)
//   - setCachedPrice(r,p) → upsert, fire-and-forget at the caller

import type { FlightPrice } from "@/types";
import { createServiceClient } from "@/lib/supabase/server";

export interface RouteKey {
  origin: string;
  destination: string;
  depart: string;
  returnDate?: string;
  // Currency MUST be part of the key — otherwise the first request for a route
  // locks in its currency for every subsequent reader, even if they asked for
  // a different one. Symptom on /deals: one card shows C$, the next shows $.
  currency?: string;
}

const TTL_MS = 24 * 60 * 60 * 1000;
const TABLE = "flight_price_cache";

export function routeKey(r: RouteKey): string {
  return [
    r.origin.toUpperCase(),
    r.destination.toUpperCase(),
    r.depart,
    r.returnDate ?? "OW",
    (r.currency ?? "EUR").toUpperCase(),
  ].join("|");
}

export async function getCachedPrice(r: RouteKey): Promise<FlightPrice | null> {
  try {
    const supabase = createServiceClient();
    const key = routeKey(r);
    const { data, error } = await supabase
      .from(TABLE)
      .select("payload, expires_at")
      .eq("route_key", key)
      .maybeSingle();

    if (error) {
      console.warn(`[flight-cache] read_error key=${key} msg=${error.message}`);
      return null;
    }
    if (!data) return null;

    const expiresAt = new Date(data.expires_at as string).getTime();
    if (Number.isNaN(expiresAt) || expiresAt <= Date.now()) return null;

    return data.payload as FlightPrice;
  } catch (err) {
    const msg = err instanceof Error ? err.message : "unknown";
    console.warn(`[flight-cache] read_exception msg=${msg}`);
    return null;
  }
}

/**
 * Batch read — one Supabase round-trip for N routes. Used by the
 * /api/flights/prices/batch endpoint so /deals doesn't fan out to 30
 * sequential GETs. Returns a Map keyed by routeKey(); routes not in the
 * cache (or expired) are simply absent from the result.
 */
export async function getCachedPricesBatch(
  routes: RouteKey[],
): Promise<Map<string, FlightPrice>> {
  const out = new Map<string, FlightPrice>();
  if (routes.length === 0) return out;
  try {
    const supabase = createServiceClient();
    const keys = routes.map((r) => routeKey(r));
    const { data, error } = await supabase
      .from(TABLE)
      .select("route_key, payload, expires_at")
      .in("route_key", keys);
    if (error) {
      console.warn(`[flight-cache] batch_read_error msg=${error.message}`);
      return out;
    }
    const now = Date.now();
    for (const row of data ?? []) {
      const r = row as {
        route_key: string;
        payload: FlightPrice;
        expires_at: string;
      };
      const expiresAt = new Date(r.expires_at).getTime();
      if (Number.isNaN(expiresAt) || expiresAt <= now) continue;
      out.set(r.route_key, r.payload);
    }
    return out;
  } catch (err) {
    const msg = err instanceof Error ? err.message : "unknown";
    console.warn(`[flight-cache] batch_read_exception msg=${msg}`);
    return out;
  }
}

export async function setCachedPrice(
  r: RouteKey,
  price: FlightPrice
): Promise<void> {
  try {
    const supabase = createServiceClient();
    const key = routeKey(r);
    const now = Date.now();
    const row = {
      route_key: key,
      origin: r.origin.toUpperCase(),
      destination: r.destination.toUpperCase(),
      depart: r.depart,
      return_date: r.returnDate ?? null,
      payload: price,
      fetched_at: new Date(now).toISOString(),
      expires_at: new Date(now + TTL_MS).toISOString(),
    };
    const { error } = await supabase
      .from(TABLE)
      .upsert(row, { onConflict: "route_key" });
    if (error) {
      console.warn(`[flight-cache] write_error key=${key} msg=${error.message}`);
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : "unknown";
    console.warn(`[flight-cache] write_exception msg=${msg}`);
  }
}
