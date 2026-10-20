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
//   - readWindForecastsForServe(spotIds)        → fresh + stale for render paths
//   - upsertWindForecastsBatch(rows)            → batched L2 writes

import type { HourlyWind } from "@/types";
import { createServiceClient } from "@/lib/supabase/server";

// 3 hours. Was 30 min, but that freshness bought nothing — the product is
// trip planning on 14-day forecasts, where 3h staleness is invisible — and it
// cost everything: keeping 416 spots fresh at 30-min TTL needs a fan-out
// cadence that Open-Meteo's per-IP burst throttling won't sustain from
// Vercel, GitHub runners, OR a residential IP (all three got limited on
// 2026-07-03). At 3h + a 2h warm cadence the call volume stays under the
// radar. The 24h stale fallback in wind-api covers missed warms.
export const WIND_L2_TTL_MS = 3 * 60 * 60 * 1000;
const TABLE = "wind_forecast_cache";

/** Fail fast on wedged Postgres — never hold a render on a connection storm. */
export const WIND_DB_TIMEOUT_MS = 2_500;
/** After a DB error, skip L2 reads/writes briefly so retries don't amplify outages. */
const DB_BACKOFF_MS = 45_000;

let dbBackoffUntil = 0;

export function resetWindCacheBackoffForTests(): void {
  dbBackoffUntil = 0;
}

export function isWindCacheInBackoff(): boolean {
  return Date.now() < dbBackoffUntil;
}

function noteDbFailure(kind: string, detail: string): void {
  dbBackoffUntil = Date.now() + DB_BACKOFF_MS;
  console.warn(`[wind-cache] ${kind} msg=${detail} backoff_ms=${DB_BACKOFF_MS}`);
}

async function withDbTimeout<T>(work: PromiseLike<T>, label: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      work,
      new Promise<T>((_, reject) => {
        timer = setTimeout(
          () => reject(new Error(`${label}_timeout`)),
          WIND_DB_TIMEOUT_MS,
        );
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

function inBackoff(): boolean {
  return Date.now() < dbBackoffUntil;
}

export async function getCachedWindForecast(
  spotId: string,
): Promise<HourlyWind[] | null> {
  if (inBackoff()) return null;
  try {
    const supabase = createServiceClient();
    const { data, error } = await withDbTimeout(
      supabase
        .from(TABLE)
        .select("payload, expires_at")
        .eq("spot_id", spotId)
        .maybeSingle(),
      "read",
    );
    if (error) {
      noteDbFailure("read_error", `spot=${spotId} ${error.message}`);
      return null;
    }
    if (!data) return null;
    const expiresAt = new Date(data.expires_at as string).getTime();
    if (Number.isNaN(expiresAt) || expiresAt <= Date.now()) return null;
    return validWindForecast(data.payload) ? data.payload : null;
  } catch (err) {
    const msg = err instanceof Error ? err.message : "unknown";
    noteDbFailure("read_exception", `spot=${spotId} ${msg}`);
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
  if (spotIds.length === 0 || inBackoff()) return out;
  try {
    const supabase = createServiceClient();
    const { data, error } = await withDbTimeout(
      supabase
        .from(TABLE)
        .select("spot_id, payload, expires_at")
        .in("spot_id", spotIds),
      "batch_read",
    );
    if (error) {
      noteDbFailure("batch_read_error", `count=${spotIds.length} ${error.message}`);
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
    noteDbFailure("batch_read_exception", `count=${spotIds.length} ${msg}`);
    return out;
  }
}

export interface ServeWindReadResult {
  /** Best available forecast per spot (fresh L2 preferred, else stale). */
  forecasts: Map<string, HourlyWind[]>;
  /** Spot IDs that should get a deduped background refresh (missing or expired). */
  needsRefresh: string[];
}

// Single-query read for SSR / render paths: serves expired rows as degraded
// data and reports which spots still need a background warm.
export async function readWindForecastsForServe(
  spotIds: string[],
  staleMaxAgeMs = 48 * 60 * 60 * 1000,
): Promise<ServeWindReadResult> {
  const forecasts = new Map<string, HourlyWind[]>();
  const needsRefresh: string[] = [];
  if (spotIds.length === 0) return { forecasts, needsRefresh };
  if (inBackoff()) {
    return { forecasts, needsRefresh: [...spotIds] };
  }

  try {
    const supabase = createServiceClient();
    const { data, error } = await withDbTimeout(
      supabase
        .from(TABLE)
        .select("spot_id, payload, fetched_at, expires_at")
        .in("spot_id", spotIds),
      "serve_read",
    );
    if (error) {
      noteDbFailure("serve_read_error", `count=${spotIds.length} ${error.message}`);
      return { forecasts, needsRefresh: [...spotIds] };
    }

    const now = Date.now();
    const staleCutoff = now - staleMaxAgeMs;
    const seen = new Set<string>();

    for (const row of data ?? []) {
      const r = row as {
        spot_id: string;
        payload: HourlyWind[];
        fetched_at: string;
        expires_at: string;
      };
      seen.add(r.spot_id);
      if (!validWindForecast(r.payload)) {
        needsRefresh.push(r.spot_id);
        continue;
      }
      const expiresAt = new Date(r.expires_at).getTime();
      const fetchedAt = new Date(r.fetched_at).getTime();
      const fresh = !Number.isNaN(expiresAt) && expiresAt > now;
      const staleOk =
        !Number.isNaN(fetchedAt) && fetchedAt >= staleCutoff;
      if (fresh || staleOk) {
        forecasts.set(r.spot_id, r.payload);
      }
      if (!fresh) needsRefresh.push(r.spot_id);
    }

    for (const id of spotIds) {
      if (!seen.has(id)) needsRefresh.push(id);
    }

    return { forecasts, needsRefresh };
  } catch (err) {
    const msg = err instanceof Error ? err.message : "unknown";
    noteDbFailure("serve_read_exception", `count=${spotIds.length} ${msg}`);
    return { forecasts, needsRefresh: [...spotIds] };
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
  if (spotIds.length === 0 || inBackoff()) return out;
  try {
    const supabase = createServiceClient();
    const { data, error } = await withDbTimeout(
      supabase
        .from(TABLE)
        .select("spot_id, payload, fetched_at")
        .in("spot_id", spotIds),
      "stale_read",
    );
    if (error) {
      noteDbFailure("stale_read_error", `count=${spotIds.length} ${error.message}`);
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
    noteDbFailure("stale_read_exception", `count=${spotIds.length} ${msg}`);
    return out;
  }
}

export async function setCachedWindForecast(
  spotId: string,
  hourly: HourlyWind[],
): Promise<void> {
  await upsertWindForecastsBatch([{ spotId, hourly }]);
}

export async function upsertWindForecastsBatch(
  rows: Array<{ spotId: string; hourly: HourlyWind[] }>,
): Promise<void> {
  if (rows.length === 0 || inBackoff()) return;
  const valid = rows.filter((r) => validWindForecast(r.hourly));
  if (valid.length === 0) return;

  const now = Date.now();
  const payload = valid.map(({ spotId, hourly }) => ({
    spot_id: spotId,
    payload: hourly,
    fetched_at: new Date(now).toISOString(),
    expires_at: new Date(now + WIND_L2_TTL_MS).toISOString(),
  }));

  const CHUNK = 25;
  try {
    const supabase = createServiceClient();
    for (let i = 0; i < payload.length; i += CHUNK) {
      const chunk = payload.slice(i, i + CHUNK);
      const { error } = await withDbTimeout(
        supabase.from(TABLE).upsert(chunk, { onConflict: "spot_id" }),
        "batch_write",
      );
      if (error) {
        noteDbFailure("batch_write_error", `count=${chunk.length} ${error.message}`);
        return;
      }
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : "unknown";
    noteDbFailure("batch_write_exception", msg);
  }
}
