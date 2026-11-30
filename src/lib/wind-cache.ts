import { validWindForecast } from "@/lib/wind-validation";
// src/lib/wind-cache.ts
// SERVER-ONLY. L2 persistent cache for Open-Meteo wind forecasts, backed by
// Supabase. The in-memory CACHE in wind-api.ts is L1 (per-instance, fast but
// lost on cold start). This module persists forecasts (WIND_L2_TTL_MS) so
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

// 6 hours. History: 30 min → 3h (2026-07, Open-Meteo per-IP throttling) →
// 6h (2026-11, Supabase free-tier Disk IO budget). The product is trip
// planning on 14-day forecasts, where a few hours of staleness is invisible,
// but every refresh rewrites a ~7 KB jsonb row (TOAST + WAL + index). At 3h
// TTL with a 2h warm cadence each spot was rewritten every ~4h (~2,400
// writes/day, ~94% of all DB writes). At 6h + 2h cadence each run refreshes
// roughly a third of the spots and each spot is rewritten every ~6h.
// The 48h stale fallback in wind-api covers missed warms.
export const WIND_L2_TTL_MS = 6 * 60 * 60 * 1000;
/**
 * Random reduction applied to each row's expires_at. Without it, spots that
 * were written in the same run (e.g. after an outage) expire together forever
 * and every later warm run is either a burst or idle. Jitter spreads them out.
 */
export const WIND_L2_TTL_JITTER_MS = 45 * 60 * 1000;
/** Rows per upsert request (one transaction / WAL flush per request). */
export const WIND_WRITE_BATCH_SIZE = 25;
/**
 * Postgres function (migration 020) that returns only the first N hours of
 * each payload, so trending rebuilds don't ship full 14-day forecasts.
 */
const SERVE_SLICE_RPC = "wind_forecast_serve_slice";
const TABLE = "wind_forecast_cache";

/** Fail fast on wedged Postgres — never hold a render on a connection storm. */
export const WIND_DB_TIMEOUT_MS = 2_500;
/**
 * Bulk serve reads (homepage trending, /api/trending) pull hundreds of rows.
 * One mega `.in()` of ~725 fly-to spots (~40 MB JSON) timed out under
 * WIND_DB_TIMEOUT_MS and tripped the instance-wide backoff. Chunk + budget
 * instead: ~50 ids per query, limited parallelism, overall ~6s.
 */
export const SERVE_READ_CHUNK_SIZE = 50;
export const SERVE_READ_BUDGET_MS = 6_000;
export const SERVE_READ_CONCURRENCY = 3;
/**
 * Background warm-bundle write (computeAndStoreTrendingWarm): larger budget,
 * smaller chunks so the scan can finish and actually upsert `__trending__:bundle`.
 * Render paths keep the tighter SERVE_READ_* defaults above.
 */
export const WARM_SERVE_READ_CHUNK_SIZE = 10;
export const WARM_SERVE_READ_BUDGET_MS = 30_000;
export const WARM_SERVE_READ_CONCURRENCY = 2;
/** Per-chunk AbortSignal timeout for warm writes (render still uses WIND_DB_TIMEOUT_MS). */
export const WARM_SERVE_READ_CHUNK_TIMEOUT_MS = 5_000;
/**
 * Hours kept from each L2 payload for trending rank (7 local days).
 * Full Open-Meteo rows are ~336h; ranking only needs the first week.
 * Sliced in Postgres by wind_forecast_serve_slice (migration 020); also
 * re-applied client-side after read as a guard / pre-migration fallback.
 */
export const TRENDING_SERVE_PAYLOAD_HOURS = 7 * 24;
/** After a DB error, skip L2 reads/writes briefly so retries don't amplify outages. */
const DB_BACKOFF_MS = 45_000;

export interface ServeReadOptions {
  chunkSize?: number;
  budgetMs?: number;
  concurrency?: number;
  /** Override per-chunk AbortSignal.timeout (defaults to WIND_DB_TIMEOUT_MS). */
  chunkTimeoutMs?: number;
  /**
   * When true, truncate each forecast to TRENDING_SERVE_PAYLOAD_HOURS after
   * the row arrives. With migration 020 the DB returns only that slice.
   */
  trimPayloadHours?: number;
}

let dbBackoffUntil = 0;
/** Set once the slice RPC is known missing (migration 020 not applied yet). */
let sliceRpcUnavailable = false;

export function resetWindCacheBackoffForTests(): void {
  dbBackoffUntil = 0;
  sliceRpcUnavailable = false;
}

/**
 * Clear the instance-wide DB backoff. For batch jobs (warm-wind) that want a
 * clean read after an earlier blip; render paths never need this.
 */
export function clearWindCacheBackoff(): void {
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
  /**
   * True when the read stopped early (budget, chunk timeout, or hard error)
   * and some requested ids were never queried. Callers may prefer a last-good
   * cached list over ranking an empty/partial map as "no wind today".
   */
  incomplete?: boolean;
}

type ServeRow = {
  spot_id: string;
  payload: HourlyWind[];
  fetched_at: string;
  expires_at: string;
};

function mergeServeRows(
  rows: ServeRow[],
  requestedIds: string[],
  staleMaxAgeMs: number,
  forecasts: Map<string, HourlyWind[]>,
  needsRefresh: string[],
): void {
  const now = Date.now();
  const staleCutoff = now - staleMaxAgeMs;
  const seen = new Set<string>();

  for (const r of rows) {
    seen.add(r.spot_id);
    if (!validWindForecast(r.payload)) {
      needsRefresh.push(r.spot_id);
      continue;
    }
    const expiresAt = new Date(r.expires_at).getTime();
    const fetchedAt = new Date(r.fetched_at).getTime();
    const fresh = !Number.isNaN(expiresAt) && expiresAt > now;
    const staleOk = !Number.isNaN(fetchedAt) && fetchedAt >= staleCutoff;
    if (fresh || staleOk) {
      forecasts.set(r.spot_id, r.payload);
    }
    if (!fresh) needsRefresh.push(r.spot_id);
  }

  for (const id of requestedIds) {
    if (!seen.has(id)) needsRefresh.push(id);
  }
}

function isTimeoutError(err: unknown): boolean {
  if (!err || typeof err !== "object") {
    return /_timeout|(?<![A-Za-z])timeout(?![A-Za-z])/i.test(String(err));
  }
  const name = "name" in err ? String((err as { name: unknown }).name) : "";
  if (name === "AbortError" || name === "TimeoutError") return true;
  const message =
    "message" in err ? String((err as { message: unknown }).message) : "";
  // Real cancellations from AbortSignal.timeout / fetch abort — not typos like
  // "abortSignal is not a function" from a broken mock.
  if (/\baborted\b|_timeout|serve_read_timeout|trending_warm_.*timeout/i.test(message)) {
    return true;
  }
  if (/\btimeout\b/i.test(message) && !/is not a function/i.test(message)) {
    return true;
  }
  return false;
}

function trimHourlyPayload(
  payload: HourlyWind[],
  maxHours: number | undefined,
): HourlyWind[] {
  if (maxHours == null || maxHours <= 0 || payload.length <= maxHours) {
    return payload;
  }
  return payload.slice(0, maxHours);
}

type ServeChunkResult = { data: unknown[] | null; error: { message: string } | null };

function isMissingRpcError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const code = "code" in error ? String((error as { code: unknown }).code) : "";
  if (code === "PGRST202" || code === "42883") return true;
  const message =
    "message" in error ? String((error as { message: unknown }).message) : "";
  return /could not find the function|function .* does not exist/i.test(message);
}

/**
 * One serve-read chunk. When the caller only needs the first `trimHours`
 * hours, ask Postgres for just that slice (migration 020) instead of the full
 * 336-hour payload. Falls back to the plain table read if the function isn't
 * deployed yet, so code and migration can ship in either order.
 */
async function queryServeChunk(
  supabase: ReturnType<typeof createServiceClient>,
  chunkIds: string[],
  timeoutMs: number,
  trimHours: number | undefined,
): Promise<ServeChunkResult> {
  if (
    trimHours != null &&
    trimHours > 0 &&
    !sliceRpcUnavailable &&
    typeof (supabase as { rpc?: unknown }).rpc === "function"
  ) {
    const res = (await supabase
      .rpc(SERVE_SLICE_RPC, { p_spot_ids: chunkIds, p_hours: trimHours })
      .abortSignal(AbortSignal.timeout(timeoutMs))) as ServeChunkResult;
    if (!res.error || !isMissingRpcError(res.error)) return res;
    sliceRpcUnavailable = true;
    console.warn(
      `[wind-cache] serve_slice_rpc_missing msg=${res.error.message} fallback=full_payload`,
    );
  }
  return (await supabase
    .from(TABLE)
    .select("spot_id, payload, fetched_at, expires_at")
    .in("spot_id", chunkIds)
    .abortSignal(AbortSignal.timeout(timeoutMs))) as ServeChunkResult;
}

/**
 * Chunked L2 read for SSR / render paths: serves expired rows as degraded
 * data and reports which spots still need a background warm.
 *
 * Large id lists are split into SERVE_READ_CHUNK_SIZE queries with limited
 * parallelism and an overall SERVE_READ_BUDGET_MS. Chunk timeouts do NOT trip
 * the instance-wide 45s backoff (that was poisoning /spots/* after homepage
 * mega-reads failed). Hard Supabase errors still back off.
 *
 * Timeouts use `.abortSignal(AbortSignal.timeout(...))` (same as warm-wind
 * cron) so the HTTP request is cancelled. A bare Promise.race left PostgREST
 * sessions "idle in transaction" and piled up until even one-row lookups hung.
 */
export async function readWindForecastsForServe(
  spotIds: string[],
  staleMaxAgeMs = 48 * 60 * 60 * 1000,
  options?: ServeReadOptions,
): Promise<ServeWindReadResult> {
  const forecasts = new Map<string, HourlyWind[]>();
  const needsRefresh: string[] = [];
  if (spotIds.length === 0) return { forecasts, needsRefresh };
  if (inBackoff()) {
    return { forecasts, needsRefresh: [...spotIds], incomplete: true };
  }

  const chunkSize = options?.chunkSize ?? SERVE_READ_CHUNK_SIZE;
  const budgetMs = options?.budgetMs ?? SERVE_READ_BUDGET_MS;
  const concurrency = options?.concurrency ?? SERVE_READ_CONCURRENCY;
  const defaultChunkTimeout = options?.chunkTimeoutMs ?? WIND_DB_TIMEOUT_MS;
  const trimHours = options?.trimPayloadHours;

  const chunks: string[][] = [];
  for (let i = 0; i < spotIds.length; i += chunkSize) {
    chunks.push(spotIds.slice(i, i + chunkSize));
  }

  const deadline = Date.now() + budgetMs;
  let nextChunk = 0;
  let incomplete = false;
  let hardError = false;
  const chunkOk = new Array<boolean>(chunks.length).fill(false);

  let supabase: ReturnType<typeof createServiceClient>;
  try {
    supabase = createServiceClient();
  } catch (err) {
    // Missing env (common on preview without Supabase) is not a DB outage —
    // do not trip the 45s instance backoff.
    const msg = err instanceof Error ? err.message : "unknown";
    console.warn(
      `[wind-cache] serve_read_unconfigured msg=count=${spotIds.length} ${msg}`,
    );
    return { forecasts, needsRefresh: [...spotIds], incomplete: true };
  }

  async function readChunk(index: number): Promise<void> {
    const chunkIds = chunks[index];
    if (hardError) return;
    const remaining = deadline - Date.now();
    if (remaining < 50) {
      incomplete = true;
      return;
    }
    const chunkTimeoutMs = Math.min(defaultChunkTimeout, remaining);
    try {
      const { data, error } = await queryServeChunk(
        supabase,
        chunkIds,
        chunkTimeoutMs,
        trimHours,
      );
      if (error) {
        if (isTimeoutError(error)) {
          incomplete = true;
          console.warn(
            `[wind-cache] serve_read_chunk_timeout msg=count=${chunkIds.length} budget_left_ms=${Math.max(0, deadline - Date.now())}`,
          );
          return;
        }
        hardError = true;
        incomplete = true;
        noteDbFailure(
          "serve_read_error",
          `count=${chunkIds.length} ${error.message}`,
        );
        return;
      }
      const rows = ((data ?? []) as ServeRow[]).map((r) => ({
        ...r,
        payload: Array.isArray(r.payload)
          ? trimHourlyPayload(r.payload, trimHours)
          : r.payload,
      }));
      mergeServeRows(
        rows,
        chunkIds,
        staleMaxAgeMs,
        forecasts,
        needsRefresh,
      );
      chunkOk[index] = true;
    } catch (err) {
      incomplete = true;
      if (isTimeoutError(err)) {
        // Soft fail: log without tripping instance-wide backoff so small
        // spot pages keep reading L2 after a bulk homepage timeout.
        console.warn(
          `[wind-cache] serve_read_chunk_timeout msg=count=${chunkIds.length} budget_left_ms=${Math.max(0, deadline - Date.now())}`,
        );
        return;
      }
      hardError = true;
      const msg = err instanceof Error ? err.message : "unknown";
      noteDbFailure("serve_read_exception", `count=${chunkIds.length} ${msg}`);
    }
  }

  async function worker(): Promise<void> {
    while (!hardError) {
      const i = nextChunk++;
      if (i >= chunks.length) return;
      if (Date.now() >= deadline) {
        incomplete = true;
        return;
      }
      await readChunk(i);
    }
  }

  const workers = Math.min(concurrency, chunks.length);
  await Promise.all(Array.from({ length: workers }, () => worker()));

  for (let i = 0; i < chunks.length; i++) {
    if (chunkOk[i]) continue;
    incomplete = true;
    for (const id of chunks[i]) {
      if (!forecasts.has(id)) needsRefresh.push(id);
    }
  }

  return { forecasts, needsRefresh, incomplete };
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

/**
 * Write profile for bulk warm jobs. Rows are ~40–55 KB of jsonb each, so
 * 25-row upserts (~1.2 MB) with a 2.5 s race-timeout regularly timed out, and
 * the timeout tripped the 45 s instance backoff that made every later write
 * in the run silently no-op (2026-11 warm-wind failures).
 */
export const WARM_WRITE_CHUNK_SIZE = 5;
export const WARM_WRITE_TIMEOUT_MS = 15_000;
/**
 * Waits before each retry. PostgREST hiccups ("Could not query the database
 * for the schema cache") last a few seconds; an immediate retry hit the same
 * window in the first live run.
 */
export const WARM_WRITE_RETRY_DELAYS_MS = [2_000, 5_000];

function rowsForUpsert(rows: Array<{ spotId: string; hourly: HourlyWind[] }>) {
  const now = Date.now();
  return rows
    .filter((r) => validWindForecast(r.hourly))
    .map(({ spotId, hourly }) => ({
      spot_id: spotId,
      payload: hourly,
      fetched_at: new Date(now).toISOString(),
      expires_at: new Date(
        now + WIND_L2_TTL_MS - Math.floor(Math.random() * WIND_L2_TTL_JITTER_MS),
      ).toISOString(),
    }));
}

/**
 * Warm-job upsert: small chunks, one request in flight, a real AbortSignal
 * timeout (so PostgREST stops the work), one retry per chunk. Ignores and
 * never sets the render-path backoff. Returns how many rows were written.
 */
export async function upsertWindForecastsWarm(
  rows: Array<{ spotId: string; hourly: HourlyWind[] }>,
  sleep: (ms: number) => Promise<void> = (ms) => new Promise((r) => setTimeout(r, ms)),
): Promise<{ written: number; failed: number }> {
  const payload = rowsForUpsert(rows);
  let written = 0;
  let failed = rows.length - payload.length;
  if (payload.length === 0) return { written, failed };
  const supabase = createServiceClient();
  for (let i = 0; i < payload.length; i += WARM_WRITE_CHUNK_SIZE) {
    const chunk = payload.slice(i, i + WARM_WRITE_CHUNK_SIZE);
    let lastError = "";
    let ok = false;
    for (let attempt = 0; attempt <= WARM_WRITE_RETRY_DELAYS_MS.length && !ok; attempt++) {
      if (attempt > 0) await sleep(WARM_WRITE_RETRY_DELAYS_MS[attempt - 1]);
      try {
        const { error } = await supabase
          .from(TABLE)
          .upsert(chunk, { onConflict: "spot_id" })
          .abortSignal(AbortSignal.timeout(WARM_WRITE_TIMEOUT_MS));
        if (error) lastError = error.message;
        else ok = true;
      } catch (err) {
        lastError = err instanceof Error ? err.message : "unknown";
      }
    }
    if (ok) {
      written += chunk.length;
    } else {
      failed += chunk.length;
      console.warn(`[wind-cache] warm_write_failed count=${chunk.length} msg=${lastError}`);
    }
  }
  return { written, failed };
}

export async function upsertWindForecastsBatch(
  rows: Array<{ spotId: string; hourly: HourlyWind[] }>,
): Promise<void> {
  if (rows.length === 0 || inBackoff()) return;
  const payload = rowsForUpsert(rows);
  if (payload.length === 0) return;

  const CHUNK = WIND_WRITE_BATCH_SIZE;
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
