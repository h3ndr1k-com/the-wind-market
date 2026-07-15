// src/lib/flight-prices-cache.ts
// SERVER-ONLY. Read/write the flight_prices table (migration 014) — the
// short-TTL cache of CURRENT fixed-date quotes for the deal engine. TTL is
// enforced here via fetched_at + cacheTtlMs(departDate) (reused from
// flight-cache.ts so freshness rules match the legacy price cache).

import { createServiceClient } from "@/lib/supabase/server";
import { cacheTtlMs } from "@/lib/flight-cache";

const TABLE = "flight_prices";

export type PriceSource = "travelpayouts" | "duffel";

export interface CurrentPrice {
  currentValue: number;
  currency: string;
  source: PriceSource;
  numConnections: number | null;
  deepLink: string | null;
  fetchedAt: string;
}

export interface PriceKey {
  origin: string;
  dest: string;
  departDate: string;        // YYYY-MM-DD
  returnDate?: string | null; // YYYY-MM-DD, null/undefined = one-way
}

/** Returns the cached current quote if present and fresh, else null. */
export async function getCurrentPrice(
  k: PriceKey,
  maxAgeMs: number = cacheTtlMs(k.departDate),
): Promise<CurrentPrice | null> {
  try {
    const supabase = createServiceClient();
    let q = supabase
      .from(TABLE)
      .select("current_value, currency, source, num_connections, deep_link, fetched_at")
      .eq("origin_iata", k.origin.toUpperCase())
      .eq("dest_iata", k.dest.toUpperCase())
      .eq("depart_date", k.departDate);
    q = k.returnDate ? q.eq("return_date", k.returnDate) : q.is("return_date", null);

    const { data, error } = await q.maybeSingle();
    if (error) {
      console.warn(`[flight-prices] read_error ${k.origin}->${k.dest} ${k.departDate}: ${error.message}`);
      return null;
    }
    if (!data) return null;

    const fetchedAt = new Date(data.fetched_at as string).getTime();
    if (Number.isNaN(fetchedAt) || Date.now() - fetchedAt > maxAgeMs) return null;

    return {
      currentValue: Number(data.current_value),
      currency: String(data.currency),
      source: data.source as PriceSource,
      numConnections: data.num_connections == null ? null : Number(data.num_connections),
      deepLink: data.deep_link == null ? null : String(data.deep_link),
      fetchedAt: String(data.fetched_at),
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : "unknown";
    console.warn(`[flight-prices] read_exception ${msg}`);
    return null;
  }
}

export async function setCurrentPrice(
  k: PriceKey,
  p: { currentValue: number; currency?: string; source: PriceSource; numConnections?: number | null; deepLink?: string | null },
): Promise<void> {
  try {
    const supabase = createServiceClient();
    const row = {
      origin_iata: k.origin.toUpperCase(),
      dest_iata: k.dest.toUpperCase(),
      depart_date: k.departDate,
      return_date: k.returnDate ?? null,
      current_value: p.currentValue,
      currency: (p.currency ?? "USD").toUpperCase(),
      source: p.source,
      num_connections: p.numConnections ?? null,
      deep_link: p.deepLink ?? null,
      fetched_at: new Date().toISOString(),
    };
    const { error } = await supabase
      .from(TABLE)
      .upsert(row, { onConflict: "origin_iata,dest_iata,depart_date,return_date" });
    if (error) {
      console.warn(`[flight-prices] write_error ${k.origin}->${k.dest} ${k.departDate}: ${error.message}`);
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : "unknown";
    console.warn(`[flight-prices] write_exception ${msg}`);
  }
}
