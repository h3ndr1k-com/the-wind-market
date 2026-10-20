import { validWindForecast } from "@/lib/wind-validation";
// src/lib/wind-cache.ts
// SERVER-ONLY. L2 persistent cache for Open-Meteo wind forecasts, backed by
// Supabase. The in-memory CACHE in wind-api.ts is L1 (per-instance, fast but
// lost on cold start). This module persists forecasts for 30 minutes so
// cold-started serverless instances skip the Open-Meteo fan-out.
//
// Public API:
//   - getCachedWindForecast(spotId)             → HourlyWind[] | null
//   - setCachedWindForecast(spotId, hourly)     → void (fire-and-forget OK)
//   - getCachedWindForecasts(spotIds)           → Map<spotId, HourlyWind[]>

import type { HourlyWind } from "@/types";
import { createServiceClient } from "@/lib/supabase/server";

// 3 hours. Was 30 min, but that freshness bought nothing — the product is
// trip planning on 14-day forecasts, where 3h staleness is invisible — and it
// cost everything: keeping 416 spots fresh at 30-min TTL needs a fan-out
// cadence that Open-Meteo's per-IP burst throttling won't sustain from
// Vercel, GitHub runners, OR a residential IP (all three got limited on
// 2026-07-03). At 3h + a 2h warm cadence the call volume stays under the
// radar. The 24h stale fallback in wind-api covers missed warms.
const TTL_MS = 3 * 60 * 60 * 1000;
const TABLE = "wind_forecast_cache";

export async function getCachedWindForecast(
  spotId: string,
): Promise<HourlyWind[] | null> {
  try {
    const supabase = createServiceClient();
    const { data, error } = await supabase
      .from(TABLE)
      .select("payload, expires_at")
      .eq("spot_id", spotId)
      .maybeSingle();
    if (error) {
      console.warn(`[wind-cache] read_error spot=${spotId} msg=${error.message}`);
      return null;
    }
    if (!data) return null;
    const expiresAt = new Date(data.expires_at as string).getTime();
    if (Number.isNaN(expiresAt) || expiresAt <= Date.now()) return null;
    return validWindForecast(data.payload) ? data.payload : null;
  } catch (err) {
    const msg = err instanceof Error ? err.message : "unknown";
    console.warn(`[wind-cache] read_exception spot=${spotId} msg=${msg}`);
    return null;
  }
}

// Batch read for the per-request hot path on /api/destinations. One query
// returns all hit rows; misses fall through to the upstream fetch in
// wind-api.ts.
export async function getCachedWindForecasts(
  spotIds: string[],
): Promise<Map<string, HourlyWind[]>> {
  const out = new Map<string, HourlyWind[]>();
  if (spotIds.length === 0) return out;
  try {
    const supabase = createServiceClient();
    const { data, error } = await supabase
      .from(TABLE)
      .select("spot_id, payload, expires_at")
      .in("spot_id", spotIds);
    if (error) {
      console.warn(`[wind-cache] batch_read_error count=${spotIds.length} msg=${error.message}`);
      return out;
    }
    const now = Date.now();
    for (const row of data ?? []) {
      const r = row as { spot_id: string; payload: HourlyWind[]; expires_at: string };
      const expiresAt = new Date(r.expires_at).getTime();
      if (Number.isNaN(expiresAt) || expiresAt <= now) continue;
      if (validWindForecast(r.payload)) out.set(r.spot_id, r.payload);
    }
    return out;
  } catch (err) {
    const msg = err instanceof Error ? err.message : "unknown";
    console.warn(`[wind-cache] batch_read_exception count=${spotIds.length} msg=${msg}`);
    return out;
  }
}

// Stale-tolerant batch read: ignores expires_at and accepts anything fetched
// within maxAgeMs (default 24h). Disaster fallback for when Open-Meteo is
// down or rate-limiting — a 6-hour-old forecast is far more useful than an
// empty row and a "forecast unavailable" screen. Callers must treat these as
// degraded data, never write them back to the cache.
export async function getStaleWindForecasts(
  spotIds: string[],
  // 48h: sized to ride out a multi-day upstream incident (Open-Meteo's
  // forecast API was down for most of 2026-07-03). A 40-hour-old 14-day
  // forecast is still far more useful to a trip planner than an empty page.
  maxAgeMs = 48 * 60 * 60 * 1000,
): Promise<Map<string, HourlyWind[]>> {
  const out = new Map<string, HourlyWind[]>();
  if (spotIds.length === 0) return out;
  try {
    const supabase = createServiceClient();
    const { data, error } = await supabase
      .from(TABLE)
      .select("spot_id, payload, fetched_at")
      .in("spot_id", spotIds);
    if (error) {
      console.warn(`[wind-cache] stale_read_error count=${spotIds.length} msg=${error.message}`);
      return out;
    }
    const cutoff = Date.now() - maxAgeMs;
    for (const row of data ?? []) {
      const r = row as { spot_id: string; payload: HourlyWind[]; fetched_at: string };
      const fetchedAt = new Date(r.fetched_at).getTime();
      if (Number.isNaN(fetchedAt) || fetchedAt < cutoff) continue;
      if (validWindForecast(r.payload)) out.set(r.spot_id, r.payload);
    }
    return out;
  } catch (err) {
    const msg = err instanceof Error ? err.message : "unknown";
    console.warn(`[wind-cache] stale_read_exception count=${spotIds.length} msg=${msg}`);
    return out;
  }
}

export async function setCachedWindForecast(
  spotId: string,
  hourly: HourlyWind[],
): Promise<void> {
  if (!validWindForecast(hourly)) return;
  try {
    const supabase = createServiceClient();
    const now = Date.now();
    const row = {
      spot_id: spotId,
      payload: hourly,
      fetched_at: new Date(now).toISOString(),
      expires_at: new Date(now + TTL_MS).toISOString(),
    };
    const { error } = await supabase
      .from(TABLE)
      .upsert(row, { onConflict: "spot_id" });
    if (error) {
      console.warn(`[wind-cache] write_error spot=${spotId} msg=${error.message}`);
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : "unknown";
    console.warn(`[wind-cache] write_exception spot=${spotId} msg=${msg}`);
  }
}
