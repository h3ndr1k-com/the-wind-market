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

import { z } from "zod";
import type { FlightPrice } from "@/types";
import { createServiceClient } from "@/lib/supabase/server";

// Mirrors FlightPrice in src/types/index.ts. Optional fields stay optional so
// older cached rows (pre-dating the flight-detail / deal-history fields) still
// validate. Used to guard stored JSON payloads before trusting them.
const FlightPriceSchema = z.object({
  amount: z.string(),
  currency: z.string(),
  isRoundTrip: z.boolean(),
  deepLinkUrl: z.string(),
  flightOfferId: z.string(),
  lastTicketingDate: z.string().nullable(),
  isMock: z.boolean().optional(),
  isSplit: z.boolean().optional(),
  outboundStops: z.number().optional(),
  returnStops: z.number().optional(),
  stopsExceedFilter: z.boolean().optional(),
  outboundDurationMin: z.number().optional(),
  outboundDepartTime: z.string().optional(),
  carrier: z.string().optional(),
  carrierIata: z.string().optional(),
  median90d: z.number().nullable().optional(),
  sampleCount: z.number().optional(),
  isDeal: z.boolean().optional(),
  discountPct: z.number().optional(),
});

export interface RouteKey {
  origin: string;
  destination: string;
  depart: string;
  returnDate?: string;
  // Stops tier. Only `0` (nonstop) carves a separate cache row ("|NS" segment);
  // 1 / 2 / null / undefined all share the default ≤1-stop tier and produce a
  // key byte-identical to today's — so every existing daily-warmed row stays
  // valid. See routeKey() and fetchCheapestPrice's effectiveCap.
  maxStops?: number | null;
  // IGNORED — kept only for caller compatibility. The cache is CANONICAL: every
  // row is stored in USD and converted to the reader's display currency at the
  // API boundary (convertFlightPrice). Keeping currency OUT of the key means one
  // row serves every currency, so a EUR/GBP/CAD reader hits the USD-warmed row
  // instead of missing and triggering a live Duffel fan-out (the pre-fix bug
  // that made the warm cron a no-op for all non-USD users).
  currency?: string;
}

const TABLE = "flight_price_cache";

/**
 * Returns the appropriate cache TTL for a flight price based on days until
 * departure. Prices near departure move fast (yield management, last-minute
 * demand) — short TTL keeps them accurate. Distant dates move slowly — long
 * TTL avoids unnecessary Duffel API calls.
 */
export function cacheTtlMs(departDate: string): number {
  const depart = new Date(departDate + "T12:00:00Z").getTime();
  const daysOut = Math.max(0, (depart - Date.now()) / (1000 * 60 * 60 * 24));
  if (daysOut <= 3)   return  2 * 60 * 60 * 1000; //   2h — last-minute, prices spike fast
  if (daysOut <= 14)  return  4 * 60 * 60 * 1000; //   4h — 2 weeks out, active seat filling
  if (daysOut <= 56)  return 24 * 60 * 60 * 1000; //  24h — homepage window (today+30); one daily 04:00 warm covers the whole day so afternoon visitors stay on cache
  if (daysOut <= 120) return 24 * 60 * 60 * 1000; //  24h — 2–4 months, barely moves daily
  return                     48 * 60 * 60 * 1000; //  48h — 4–6 months, barely moves weekly
}

export function routeKey(r: RouteKey): string {
  // Canonical key — deliberately NO currency segment (see RouteKey.currency).
  // Stored payloads are always USD; readers convert at the API boundary.
  // The "|NS" segment is appended ONLY for the nonstop tier (maxStops===0);
  // 1/2/null/undefined append nothing, keeping the key identical to the
  // pre-stops version so warmed default-tier rows still hit.
  const base = [
    r.origin.toUpperCase(),
    r.destination.toUpperCase(),
    r.depart,
    r.returnDate ?? "OW",
  ].join("|");
  return r.maxStops === 0 ? `${base}|NS` : base;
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

    const parsed = FlightPriceSchema.safeParse(data.payload);
    if (!parsed.success) {
      console.warn(`[flight-cache] payload_invalid key=${key} — treating as miss`);
      return null;
    }
    return parsed.data;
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
        payload: unknown;
        expires_at: string;
      };
      const expiresAt = new Date(r.expires_at).getTime();
      if (Number.isNaN(expiresAt) || expiresAt <= now) continue;
      const parsed = FlightPriceSchema.safeParse(r.payload);
      if (!parsed.success) {
        console.warn(`[flight-cache] batch_payload_invalid key=${r.route_key} — skipping`);
        continue;
      }
      out.set(r.route_key, parsed.data);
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
      expires_at: new Date(now + cacheTtlMs(r.depart)).toISOString(),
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
