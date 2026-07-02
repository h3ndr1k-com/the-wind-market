// src/lib/route-baselines-cache.ts
// SERVER-ONLY. Read/write the route_baselines table (migration 013) — the
// "usually $1,000" typical price per route+month used by the deal engine.
// Baselines move slowly (month-grained trend data), so they're treated as
// fresh for BASELINE_TTL_MS and refreshed from Travelpayouts on staleness.

import { createServiceClient } from "@/lib/supabase/server";

const TABLE = "route_baselines";

// Trend data is monthly and slow-moving; a week of staleness is harmless and
// keeps Travelpayouts calls rare. Tunable via env if needed later.
export const BASELINE_TTL_MS = 7 * 24 * 60 * 60 * 1000;

export interface RouteBaseline {
  typicalValue: number;
  cheapestSeen: number | null;
  currency: string;
  fetchedAt: string;
}

export interface BaselineKey {
  origin: string;
  dest: string;
  month: string; // YYYY-MM
}

/** Returns the cached baseline if present and fresh, else null. */
export async function getBaseline(k: BaselineKey): Promise<RouteBaseline | null> {
  try {
    const supabase = createServiceClient();
    const { data, error } = await supabase
      .from(TABLE)
      .select("typical_value, cheapest_seen, currency, fetched_at")
      .eq("origin_iata", k.origin.toUpperCase())
      .eq("dest_iata", k.dest.toUpperCase())
      .eq("month", k.month)
      .maybeSingle();

    if (error) {
      console.warn(`[route-baselines] read_error ${k.origin}->${k.dest} ${k.month}: ${error.message}`);
      return null;
    }
    if (!data) return null;

    const fetchedAt = new Date(data.fetched_at as string).getTime();
    if (Number.isNaN(fetchedAt) || Date.now() - fetchedAt > BASELINE_TTL_MS) return null;

    return {
      typicalValue: Number(data.typical_value),
      cheapestSeen: data.cheapest_seen == null ? null : Number(data.cheapest_seen),
      currency: String(data.currency),
      fetchedAt: String(data.fetched_at),
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : "unknown";
    console.warn(`[route-baselines] read_exception ${msg}`);
    return null;
  }
}

export async function setBaseline(
  k: BaselineKey,
  b: { typicalValue: number; cheapestSeen?: number | null; currency?: string },
): Promise<void> {
  try {
    const supabase = createServiceClient();
    const row = {
      origin_iata: k.origin.toUpperCase(),
      dest_iata: k.dest.toUpperCase(),
      month: k.month,
      typical_value: b.typicalValue,
      cheapest_seen: b.cheapestSeen ?? null,
      currency: (b.currency ?? "USD").toUpperCase(),
      fetched_at: new Date().toISOString(),
    };
    const { error } = await supabase
      .from(TABLE)
      .upsert(row, { onConflict: "origin_iata,dest_iata,month" });
    if (error) {
      console.warn(`[route-baselines] write_error ${k.origin}->${k.dest} ${k.month}: ${error.message}`);
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : "unknown";
    console.warn(`[route-baselines] write_exception ${msg}`);
  }
}
