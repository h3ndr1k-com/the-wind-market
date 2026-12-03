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
import { cacheKeysCompatible, cacheRouteKey } from "@/lib/route-key";
import { isCurrentFareBasis, isUsableCachedFare } from "@/lib/fare-selection";
import { resolveRouteTypical } from "@/lib/route-typical";

// Mirrors FlightPrice in src/types/index.ts. Optional fields stay optional so
// older cached rows (pre-dating the flight-detail / deal-history fields) still
// validate. Used to guard stored JSON payloads before trusting them.
// z.object() STRIPS keys it doesn't list: a FlightPrice field missing here is
// silently dropped from every cached read (this hid the return leg's times on
// Check flight). flight-cache.schema.test.ts guards the detail fields.
export const FlightPriceSchema = z.object({
  amount: z.string(),
  currency: z.string(),
  isRoundTrip: z.boolean(),
  deepLinkUrl: z.string(),
  flightOfferId: z.string(),
  lastTicketingDate: z.string().nullable(),
  isMock: z.boolean().optional(),
  isSplit: z.boolean().optional(),
  fareBasis: z.string().optional(),
  fareSource: z.enum(["duffel", "duffel_split", "travelpayouts"]).optional(),
  fareCorroborated: z.boolean().optional(),
  typicalSource: z.enum(["history", "baseline", "estimate"]).nullable().optional(),
  amountUsd: z.number().optional(),
  outboundStops: z.number().optional(),
  returnStops: z.number().optional(),
  stopsExceedFilter: z.boolean().optional(),
  outboundDurationMin: z.number().optional(),
  returnDurationMin: z.number().optional(),
  outboundDepartTime: z.string().optional(),
  outboundArrivalTime: z.string().optional(),
  returnDepartTime: z.string().optional(),
  returnArrivalTime: z.string().optional(),
  carrier: z.string().optional(),
  carrierIata: z.string().optional(),
  median90d: z.number().nullable().optional(),
  sampleCount: z.number().optional(),
  isDeal: z.boolean().optional(),
  discountPct: z.number().optional(),
  priceCheckedAt: z.string().optional(),
});
const CachedPriceMissSchema = z.object({
  unavailable: z.literal(true),
  reason: z.string(),
  estimateUsd: z.number().nullable().optional(),
});
const StoredPricePayloadSchema = z.union([
  FlightPriceSchema,
  CachedPriceMissSchema,
]);

export interface RouteKey {
  origin: string;
  destination: string;
  depart: string;
  returnDate?: string;
  // Passenger count is part of the L2 key (`|P{n}`). Duffel totals scale with
  // adults; a 1-adult row must never be served to a larger party.
  adults?: number;
  // Stops tier. null/undefined = uncapped (bare key, the common "no
  // preference" case); 0 = nonstop ("|NS"); 1/2 = explicit stops cap
  // ("|CAP1"/"|CAP2"). Must stay byte-identical to flight-api.ts's
  // effectiveCap/cacheKeySuffix and useFlightPricesBatch.ts's cache key.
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
  // Passenger count IS in the key (`|P{n}`). Stored payloads are USD; readers
  // convert at the API boundary.
  return cacheRouteKey(r);
}

export type CachedEntry =
  | { kind: "price"; price: FlightPrice }
  | { kind: "miss"; reason: string; estimateUsd?: number | null };

/** Unexpired exact-key row: a fare, or a short-lived miss marker. */
export async function getCachedEntry(r: RouteKey): Promise<CachedEntry | null> {
  try {
    const supabase = createServiceClient();
    const key = routeKey(r);
    const { data, error } = await supabase
      .from(TABLE)
      .select("payload, expires_at, fetched_at")
      .eq("route_key", key)
      .maybeSingle();

    if (error) {
      console.warn(`[flight-cache] read_error key=${key} msg=${error.message}`);
      return null;
    }
    if (!data) return null;

    const expiresAt = new Date(data.expires_at as string).getTime();
    if (Number.isNaN(expiresAt) || expiresAt <= Date.now()) return null;

    const parsed = StoredPricePayloadSchema.safeParse(data.payload);
    if (!parsed.success) {
      console.warn(`[flight-cache] payload_invalid key=${key} — treating as miss`);
      return null;
    }
    if ("unavailable" in parsed.data) {
      return {
        kind: "miss",
        reason: parsed.data.reason,
        estimateUsd: parsed.data.estimateUsd,
      };
    }
    // Stamp priceCheckedAt from the row's fetched_at so live=1 can honour a
    // quote younger than LIVE_QUOTE_REUSE_TTL without a second Duffel spend.
    const fetchedAt =
      typeof (data as { fetched_at?: string }).fetched_at === "string"
        ? (data as { fetched_at: string }).fetched_at
        : undefined;
    return {
      kind: "price",
      price: {
        ...parsed.data,
        priceCheckedAt: parsed.data.priceCheckedAt ?? fetchedAt,
      },
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : "unknown";
    console.warn(`[flight-cache] read_exception msg=${msg}`);
    return null;
  }
}

export async function getCachedPrice(r: RouteKey): Promise<FlightPrice | null> {
  const entry = await getCachedEntry(r);
  return entry?.kind === "price" ? entry.price : null;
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
      const parsed = StoredPricePayloadSchema.safeParse(r.payload);
      if (!parsed.success) {
        console.warn(`[flight-cache] batch_payload_invalid key=${r.route_key} — skipping`);
        continue;
      }
      if ("unavailable" in parsed.data) continue;
      out.set(r.route_key, parsed.data);
    }
    return out;
  } catch (err) {
    const msg = err instanceof Error ? err.message : "unknown";
    console.warn(`[flight-cache] batch_read_exception msg=${msg}`);
    return out;
  }
}

export interface CachedFlightPrice {
  price: FlightPrice;
  fetchedAt: string;
  cacheKey: string;
  exactDates: boolean;
}

function tripLengthDays(depart: string, returnDate?: string | null): number | null {
  if (!returnDate) return null;
  const start = new Date(`${depart}T12:00:00Z`).getTime();
  const end = new Date(`${returnDate}T12:00:00Z`).getTime();
  if (!Number.isFinite(start) || !Number.isFinite(end)) return null;
  return Math.round((end - start) / 86_400_000);
}

/**
 * Discovery read: return the newest REAL cached fare for the logical key
 * origin → destination → travel month → trip length. Unlike checkout cache
 * reads, this intentionally keeps expired rows: the UI labels their real
 * checked time and a failed background refresh must not erase useful history.
 *
 * Exact-date rows win when available; otherwise the newest row in the same
 * month with the same trip length is used. Rows that fail isUsableCachedFare
 * (legacy outliers such as two one-way tickets summed) are skipped. An
 * unexpired exact-date "no_results" or "unreliable_quote" marker suppresses
 * the fallback; "no_results" is also reported through `opts.noFlight`
 * (keyed by routeKey) so the deals list can hide the card.
 * No provider API is called here.
 */
export async function getDiscoveryPricesBatch(
  routes: RouteKey[],
  opts: { noFlight?: Set<string> } = {},
): Promise<Map<string, CachedFlightPrice>> {
  const out = new Map<string, CachedFlightPrice>();
  if (routes.length === 0) return out;
  try {
    const supabase = createServiceClient();
    const origins = [...new Set(routes.map((r) => r.origin.toUpperCase()))];
    const destinations = [...new Set(routes.map((r) => r.destination.toUpperCase()))];
    const months = routes.map((r) => r.depart.slice(0, 7)).sort();
    const firstDepart = `${months[0]}-01`;
    const afterLastMonthDate = new Date(`${months[months.length - 1]}-01T12:00:00Z`);
    afterLastMonthDate.setUTCMonth(afterLastMonthDate.getUTCMonth() + 1);
    const afterLastDepart = afterLastMonthDate.toISOString().slice(0, 10);
    const { data, error } = await supabase
      .from(TABLE)
      .select("route_key, origin, destination, depart, return_date, payload, fetched_at, expires_at")
      .in("origin", origins)
      .in("destination", destinations)
      .gte("depart", firstDepart)
      .lt("depart", afterLastDepart)
      .order("fetched_at", { ascending: false });
    if (error) {
      console.warn(`[flight-cache] discovery_read_error msg=${error.message}`);
      return out;
    }

    const now = Date.now();
    type Row = {
      route_key: string;
      origin: string;
      destination: string;
      depart: string;
      return_date: string | null;
      payload: unknown;
      fetched_at: string;
      expires_at?: string;
    };
    const rows: Array<Row & { price: FlightPrice }> = [];
    // Fresh exact-date verdicts from the quote path. Either one means the
    // quote path has nothing to show for these dates, so another week's fare
    // must not stand in for it.
    const verdictByKey = new Map<string, string>();
    for (const raw of data ?? []) {
      const row = raw as Row;
      const parsed = StoredPricePayloadSchema.safeParse(row.payload);
      if (!parsed.success) continue;
      if ("unavailable" in parsed.data) {
        const expiresAt = new Date(row.expires_at ?? "").getTime();
        const { reason } = parsed.data;
        if (
          (reason === "no_results" || reason === "unreliable_quote") &&
          Number.isFinite(expiresAt) &&
          expiresAt > now
        ) {
          verdictByKey.set(row.route_key, reason);
        }
        continue;
      }
      rows.push({ ...row, price: parsed.data });
    }

    for (const requested of routes) {
      const requestedKey = routeKey(requested);
      const verdict = verdictByKey.get(requestedKey);
      if (verdict) {
        if (verdict === "no_results") opts.noFlight?.add(requestedKey);
        continue;
      }
      const requestedMonth = requested.depart.slice(0, 7);
      const requestedTripLength = tripLengthDays(requested.depart, requested.returnDate);
      const matchingRows = rows.filter((row) => {
        return (
          row.origin.toUpperCase() === requested.origin.toUpperCase() &&
          row.destination.toUpperCase() === requested.destination.toUpperCase() &&
          row.depart.slice(0, 7) === requestedMonth &&
          tripLengthDays(row.depart, row.return_date) === requestedTripLength &&
          cacheKeysCompatible(row.route_key, requested)
        );
      });
      const needsTypical = matchingRows.some((row) => !isCurrentFareBasis(row.price));
      const typical = needsTypical
        ? await resolveRouteTypical(
            requested.origin,
            requested.destination,
            1,
            { departDate: requested.depart, isRoundTrip: !!requested.returnDate },
          )
        : null;
      const candidates = matchingRows.filter((row) =>
        isUsableCachedFare(row.price, {
          typicalUsd: typical?.median90d,
          adults: requested.adults,
        }),
      );
      const exact = candidates.find((row) => row.route_key === requestedKey);
      const chosen = exact ?? candidates[0];
      if (!chosen) continue;
      out.set(requestedKey, {
        price: { ...chosen.price, priceCheckedAt: chosen.fetched_at },
        fetchedAt: chosen.fetched_at,
        cacheKey: `${requested.origin.toUpperCase()}→${requested.destination.toUpperCase()}→${requestedMonth}→${requestedTripLength ?? "OW"}d|P${requested.adults ?? 1}`,
        exactDates: !!exact,
      });
    }
    return out;
  } catch (err) {
    const msg = err instanceof Error ? err.message : "unknown";
    console.warn(`[flight-cache] discovery_read_exception msg=${msg}`);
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

/**
 * Short-lived negative marker. The warmer uses it so the same provider miss
 * does not occupy the first worker slot every run; the price route writes
 * "no_results" / "unreliable_quote" so the next card read answers without a
 * provider spend. Discovery never shows it as a fare; an exact-date
 * "no_results" marker is reported as no flight.
 */
export async function setCachedPriceMiss(
  r: RouteKey,
  reason: string,
  ttlMs = 45 * 60 * 1000,
  extra: { estimateUsd?: number | null } = {},
): Promise<void> {
  try {
    const supabase = createServiceClient();
    const key = routeKey(r);
    const now = Date.now();
    const { error } = await supabase.from(TABLE).upsert(
      {
        route_key: key,
        origin: r.origin.toUpperCase(),
        destination: r.destination.toUpperCase(),
        depart: r.depart,
        return_date: r.returnDate ?? null,
        payload: {
          unavailable: true,
          reason,
          ...(extra.estimateUsd != null ? { estimateUsd: extra.estimateUsd } : {}),
        },
        fetched_at: new Date(now).toISOString(),
        expires_at: new Date(now + ttlMs).toISOString(),
      },
      { onConflict: "route_key" },
    );
    if (error) {
      console.warn(`[flight-cache] miss_write_error key=${key} msg=${error.message}`);
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : "unknown";
    console.warn(`[flight-cache] miss_write_exception msg=${msg}`);
  }
}
