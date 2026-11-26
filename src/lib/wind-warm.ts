// SERVER-ONLY. Bulk refresh of the L2 wind cache (wind_forecast_cache).
// Shared by scripts/warm-wind.mjs (GitHub Actions, the scheduled warmer) and
// /api/cron/warm-wind (manual runs).
//
// Never reads forecast payloads: planning reads only spot_id/fetched_at/
// expires_at, and writes go through the warm write profile (small sequential
// upserts with a real abort timeout). Full-payload reads of hundreds of rows
// were what timed out, tripped the instance backoff and silently dropped the
// run's writes (2026-11).

import type { KiteSpot } from "@/types";
import { createServiceClient } from "@/lib/supabase/server";
import {
  fetchSpotForecastShared,
  setOpenMeteoRequestsPerMinute,
  SPOT_REFRESH_CONCURRENCY,
  WindWriteBuffer,
  type OpenMeteoLimitScope,
} from "@/lib/wind-api";

const TABLE = "wind_forecast_cache";
const PLAN_CHUNK = 100;
const PLAN_TIMEOUT_MS = 10_000;
/** Stale rows younger than this are still served by render paths. */
export const SERVABLE_MAX_AGE_MS = 48 * 60 * 60 * 1000;
/** Half Open-Meteo's free 600/min, leaving room for neighbours on a shared IP. */
export const DEFAULT_OPEN_METEO_RPM = 300;
/** Pause after a per-minute 429 before fetching again. */
export const MINUTE_LIMIT_PAUSE_MS = 65_000;
/** After this many per-minute 429 pauses, stop the run instead of waiting. */
const MAX_MINUTE_PAUSES = 3;
/** Rows per warm upsert request (~45 KB jsonb each). */
export const WARM_RUN_WRITE_BATCH = 5;

export interface WarmPlan {
  /** Missing first, then expired stalest-first. Fresh rows are left out. */
  plan: KiteSpot[];
  fresh: number;
  /** Rows a render path would still serve (fresh, or fetched within 48h). */
  servable: number;
  total: number;
}

/** Metadata-only read. Throws when the table can't be read. */
export async function planWarm(spots: KiteSpot[]): Promise<WarmPlan> {
  const supabase = createServiceClient();
  const meta = new Map<string, { fetchedAt: number; expired: boolean }>();
  const now = Date.now();
  const ids = spots.map((s) => s.id);
  for (let i = 0; i < ids.length; i += PLAN_CHUNK) {
    const slice = ids.slice(i, i + PLAN_CHUNK);
    const { data, error } = await supabase
      .from(TABLE)
      .select("spot_id, fetched_at, expires_at")
      .in("spot_id", slice)
      .abortSignal(AbortSignal.timeout(PLAN_TIMEOUT_MS));
    if (error) throw new Error(`warm plan read failed: ${error.message}`);
    for (const row of data ?? []) {
      const r = row as { spot_id: string; fetched_at: string; expires_at: string };
      const fetchedAt = new Date(r.fetched_at).getTime() || 0;
      const expiresAt = new Date(r.expires_at).getTime();
      meta.set(r.spot_id, {
        fetchedAt,
        expired: Number.isNaN(expiresAt) || expiresAt <= now,
      });
    }
  }

  let fresh = 0;
  let servable = 0;
  const decorated = spots.map((spot) => {
    const m = meta.get(spot.id);
    const tier = !m ? 0 : m.expired ? 1 : 2;
    if (tier === 2) fresh += 1;
    if (tier === 2 || (m && now - m.fetchedAt < SERVABLE_MAX_AGE_MS)) servable += 1;
    return { spot, tier, fetchedAt: m?.fetchedAt ?? 0 };
  });
  decorated.sort((a, b) => a.tier - b.tier || a.fetchedAt - b.fetchedAt);
  return {
    plan: decorated.filter((d) => d.tier < 2).map((d) => d.spot),
    fresh,
    servable,
    total: spots.length,
  };
}

export type WarmStopReason =
  | "done"
  | "deadline"
  | `quota_${OpenMeteoLimitScope}`;

export interface WarmRunResult {
  planned: number;
  attempted: number;
  /** Forecasts fetched and valid. */
  fetched: number;
  /** Rows the database accepted. */
  written: number;
  /** Rows the database rejected (after retry). */
  writeFailed: number;
  /** Spots whose fetch failed or came back empty. */
  fetchFailed: number;
  rateLimited: Partial<Record<OpenMeteoLimitScope, number>>;
  stoppedReason: WarmStopReason;
  durationMs: number;
}

export interface WarmRunOptions {
  /** Absolute epoch ms after which no new spot is started. */
  deadlineAt: number;
  concurrency?: number;
  requestsPerMinute?: number | null;
  /** Injected for tests. */
  sleep?: (ms: number) => Promise<void>;
}

/**
 * Fetch and write the planned spots in order until done, the deadline, or an
 * hour/day Open-Meteo quota stop. Buffered rows are always flushed.
 */
export async function runWindWarm(
  plan: KiteSpot[],
  options: WarmRunOptions,
): Promise<WarmRunResult> {
  const startedAt = Date.now();
  const sleep = options.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const concurrency = options.concurrency ?? SPOT_REFRESH_CONCURRENCY;
  setOpenMeteoRequestsPerMinute(
    options.requestsPerMinute === undefined ? DEFAULT_OPEN_METEO_RPM : options.requestsPerMinute,
  );

  const queue = plan.map((spot) => ({ spot, retried: false }));
  const writer = new WindWriteBuffer(WARM_RUN_WRITE_BATCH, "warm");
  const rateLimited: WarmRunResult["rateLimited"] = {};
  let next = 0;
  let attempted = 0;
  let fetched = 0;
  let fetchFailed = 0;
  let stoppedReason: WarmStopReason | null = null;
  let pauseUntil = 0;
  let minutePauses = 0;

  async function worker(): Promise<void> {
    while (!stoppedReason) {
      if (Date.now() >= options.deadlineAt) {
        stoppedReason = "deadline";
        return;
      }
      const wait = pauseUntil - Date.now();
      if (wait > 0) {
        if (Date.now() + wait >= options.deadlineAt) {
          stoppedReason = "deadline";
          return;
        }
        await sleep(wait);
        continue;
      }
      const item = queue[next++];
      if (!item) return;
      if (!item.retried) attempted += 1;

      let result: Awaited<ReturnType<typeof fetchSpotForecastShared>>;
      try {
        result = await fetchSpotForecastShared(item.spot);
      } catch {
        fetchFailed += 1;
        continue;
      }
      if (result.hourly.length > 0) {
        fetched += 1;
        if (result.owner) writer.add(item.spot.id, result.hourly);
        continue;
      }
      const scope = result.rateLimited;
      if (!scope) {
        fetchFailed += 1;
        continue;
      }
      rateLimited[scope] = (rateLimited[scope] ?? 0) + 1;
      if (scope !== "minute") {
        fetchFailed += 1;
        stoppedReason = `quota_${scope}`;
        return;
      }
      // Per-minute limit: pause everyone once, re-queue this spot once.
      if (pauseUntil <= Date.now()) {
        minutePauses += 1;
        if (minutePauses > MAX_MINUTE_PAUSES) {
          fetchFailed += 1;
          stoppedReason = "quota_minute";
          return;
        }
        pauseUntil = Date.now() + MINUTE_LIMIT_PAUSE_MS;
      }
      if (item.retried) {
        fetchFailed += 1;
      } else {
        queue.push({ spot: item.spot, retried: true });
      }
    }
  }

  try {
    await Promise.all(
      Array.from({ length: Math.max(1, Math.min(concurrency, queue.length)) }, () => worker()),
    );
  } finally {
    await writer.flush();
    setOpenMeteoRequestsPerMinute(null);
  }

  return {
    planned: plan.length,
    attempted,
    fetched,
    written: writer.written,
    writeFailed: writer.failed,
    fetchFailed,
    rateLimited,
    stoppedReason: stoppedReason ?? "done",
    durationMs: Date.now() - startedAt,
  };
}
