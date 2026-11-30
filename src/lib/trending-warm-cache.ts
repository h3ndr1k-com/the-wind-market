// SERVER-ONLY. Durable precomputed trending lists written by warm-wind
// (Vercel cron + GitHub Actions script) and read by `/` + `/api/trending`.
//
// Storage: reuse `wind_forecast_cache` with a reserved synthetic spot_id
// (`__trending__:bundle`). No schema/migration/env changes. Forecast readers
// ignore these rows because `validWindForecast` rejects the payload shape.
//
// Serve path: try this L2 bundle first; on miss/stale fall back to the
// batch-read + rank path from PR A (in-memory last-good still applies).

import type { SportMode } from "@/components/providers/sport-mode-provider";
import { createServiceClient } from "@/lib/supabase/server";
import { TRENDING_CACHE_TTL_MS } from "@/lib/trending-cache";
import type { TrendingLiveCard } from "@/lib/trending-rank";
import { WIND_DB_TIMEOUT_MS } from "@/lib/wind-cache";

const TABLE = "wind_forecast_cache";

/** Reserved synthetic primary key — never a real kite spot id. */
export const TRENDING_WARM_SPOT_ID = "__trending__:bundle";

export const TRENDING_WARM_KIND = "trending_bundle_v1" as const;

export interface TrendingWarmBundle {
  kind: typeof TRENDING_WARM_KIND;
  computedAt: number;
  today: TrendingLiveCard[];
  bySport: Record<SportMode, TrendingLiveCard[]>;
}

const SPORTS: SportMode[] = ["kite", "wing", "windsurf"];

function isCard(value: unknown): value is TrendingLiveCard {
  if (!value || typeof value !== "object") return false;
  const c = value as Record<string, unknown>;
  return (
    typeof c.spotId === "string" &&
    typeof c.destinationId === "string" &&
    typeof c.name === "string" &&
    typeof c.country === "string" &&
    typeof c.windValueStars === "number" &&
    typeof c.avgWindSpeedKts === "number" &&
    Array.isArray(c.siblingNames) &&
    typeof c.nearestAirport === "string" &&
    typeof c.beginnerFriendly === "boolean" &&
    typeof c.bestSeasonLabel === "string" &&
    Array.isArray(c.skillLevels) &&
    Array.isArray(c.conditions)
  );
}

export function isTrendingWarmBundle(value: unknown): value is TrendingWarmBundle {
  if (!value || typeof value !== "object") return false;
  const b = value as Record<string, unknown>;
  if (b.kind !== TRENDING_WARM_KIND) return false;
  if (typeof b.computedAt !== "number" || !Number.isFinite(b.computedAt)) {
    return false;
  }
  if (!Array.isArray(b.today) || !b.today.every(isCard)) return false;
  if (!b.bySport || typeof b.bySport !== "object") return false;
  const bySport = b.bySport as Record<string, unknown>;
  for (const sport of SPORTS) {
    const cards = bySport[sport];
    if (!Array.isArray(cards) || !cards.every(isCard)) return false;
  }
  return true;
}

export function isTrendingWarmSpotId(spotId: string): boolean {
  return spotId.startsWith("__trending__:");
}

/**
 * How long past expires_at a warm row may still be served as a disaster
 * fallback (homepage empty / soft-nav cold instance). Fresh reads keep
 * maxStaleMs unset / 0 so TTL still applies for the happy path.
 */
export const TRENDING_WARM_STALE_FALLBACK_MS = 48 * 60 * 60 * 1000;

/**
 * Read the warm bundle if present and within TTL (expires_at).
 * Returns null on miss, expiry, bad payload, or DB errors (no instance backoff —
 * a bad warm row must not poison forecast L2 reads).
 *
 * Pass `maxStaleMs` to accept a recently-expired row instead of null — used
 * when a live re-rank would otherwise paint an empty Trending row.
 */
export async function readTrendingWarmBundle(options?: {
  maxStaleMs?: number;
}): Promise<TrendingWarmBundle | null> {
  const maxStaleMs = Math.max(0, options?.maxStaleMs ?? 0);
  try {
    const supabase = createServiceClient();
    // AbortSignal cancels the PostgREST request on timeout (Promise.race alone
    // left sessions idle in transaction and starved later lookups).
    const { data, error } = await supabase
      .from(TABLE)
      .select("payload, expires_at")
      .eq("spot_id", TRENDING_WARM_SPOT_ID)
      .abortSignal(AbortSignal.timeout(WIND_DB_TIMEOUT_MS))
      .maybeSingle();
    if (error) {
      console.warn(`[trending-warm] read_miss msg=${error.message}`);
      return null;
    }
    if (!data) return null;
    const expiresAt = new Date(data.expires_at as string).getTime();
    if (Number.isNaN(expiresAt)) return null;
    const staleBy = Date.now() - expiresAt;
    if (staleBy > maxStaleMs) return null;
    if (!isTrendingWarmBundle(data.payload)) return null;
    if (staleBy > 0) {
      console.warn(
        `[trending-warm] serve_stale age_ms=${staleBy} max_stale_ms=${maxStaleMs}`,
      );
    }
    return data.payload;
  } catch (err) {
    const msg = err instanceof Error ? err.message : "unknown";
    console.warn(`[trending-warm] read_miss msg=${msg}`);
    return null;
  }
}

/**
 * Persist one small ranked-card bundle. Skips write when every list is empty
 * so a failed rank cannot wipe a good prior row before TTL.
 */
export async function writeTrendingWarmBundle(
  bundle: Omit<TrendingWarmBundle, "kind">,
): Promise<boolean> {
  const hasAny =
    bundle.today.length > 0 ||
    SPORTS.some((s) => (bundle.bySport[s]?.length ?? 0) > 0);
  if (!hasAny) {
    console.warn("[trending-warm] skip_write reason=all_empty");
    return false;
  }

  const payload: TrendingWarmBundle = {
    kind: TRENDING_WARM_KIND,
    computedAt: bundle.computedAt,
    today: bundle.today,
    bySport: {
      kite: bundle.bySport.kite ?? [],
      wing: bundle.bySport.wing ?? [],
      windsurf: bundle.bySport.windsurf ?? [],
    },
  };

  const now = Date.now();
  const row = {
    spot_id: TRENDING_WARM_SPOT_ID,
    payload,
    fetched_at: new Date(now).toISOString(),
    expires_at: new Date(now + TRENDING_CACHE_TTL_MS).toISOString(),
  };

  try {
    const supabase = createServiceClient();
    const { error } = await supabase
      .from(TABLE)
      .upsert(row, { onConflict: "spot_id" })
      .abortSignal(AbortSignal.timeout(WIND_DB_TIMEOUT_MS));
    if (error) {
      console.warn(`[trending-warm] write_error msg=${error.message}`);
      return false;
    }
    console.log(
      `[trending-warm] wrote today=${payload.today.length} kite=${payload.bySport.kite.length} wing=${payload.bySport.wing.length} windsurf=${payload.bySport.windsurf.length}`,
    );
    return true;
  } catch (err) {
    const msg = err instanceof Error ? err.message : "unknown";
    console.warn(`[trending-warm] write_exception msg=${msg}`);
    return false;
  }
}
