import { after, NextResponse } from "next/server";
import { z } from "zod";
import { getSpotsByIds } from "@/lib/spots-db";
import {
  fetchAllWindForecasts,
  peekWindForecastsL1,
  readServeableWindForecasts,
  refreshOneSpotForecast,
  rememberWindForecastsL1,
} from "@/lib/wind-api";
import type { HourlyWind, KiteSpot } from "@/types";
import { scoreWind, summarizeSpotPageWind } from "@/lib/scoring";
import type { SportMode } from "@/components/providers/sport-mode-provider";
import { trustedClientIdentity } from "@/lib/client-identity";
import { consumeRateLimit } from "@/lib/durable-rate-limit";

// Deliberately NOT using route-level `revalidate`: it would cache partial or
// degraded payloads server-side for the full window regardless of the
// Cache-Control we set per response. Freshness layering lives in wind-api
// (L1 memory → L2 Supabase → per-URL fetch cache) where completeness is known.
export const dynamic = "force-dynamic";

// 50 = enough for the homepage to show an extensive list of top spots
// With BATCH_SIZE=5 in wind-api this is ~2s worst case, well under Open-Meteo's per-minute budget.
const MAX_SPOT_IDS = 50;
const WIND_PER_CLIENT_LIMIT = 30;
const WIND_UNTRUSTED_LIMIT = 10;
const WIND_WINDOW_MS = 60_000;
// L2 rows past their fresh TTL but younger than this are served at once and
// refreshed after the response (stale-while-revalidate). Older rows fall
// through to the blocking Open-Meteo fetch.
const SERVE_STALE_MAX_AGE_MS = 6 * 60 * 60 * 1000;

const FULL_CACHE_CONTROL =
  "public, max-age=1800, s-maxage=1800, stale-while-revalidate=1800";
const SHORT_CACHE_CONTROL = "public, max-age=120";

// Comma-separated spot IDs. Required — no fan-out fallback.
// Capped at MAX_SPOT_IDS so a stale or malicious client can't trigger a
// 339-spot fan-out that would burn Open-Meteo's rate limit.
const WindQuerySchema = z.object({
  spotIds: z
    .string()
    .min(1)
    .transform((s) => [...new Set(s.split(",").map((id) => id.trim()).filter(Boolean))])
    .pipe(z.array(z.string().min(1)).min(1).max(MAX_SPOT_IDS)),
  summary: z.literal("1").optional(),
  sport: z.enum(["kite", "wing", "windsurf"]).optional(),
});

function rateLimitedResponse(retryAfterSec: number) {
  return NextResponse.json(
    { error: "rate_limited" },
    {
      status: 429,
      headers: {
        "Retry-After": String(retryAfterSec),
        "Cache-Control": "no-store",
      },
    },
  );
}

function runAfterResponse(task: () => Promise<unknown>): void {
  try {
    after(task);
  } catch {
    // Outside a request scope (unit tests): run detached.
    void task().catch(() => undefined);
  }
}

type ResolvedWind =
  | { kind: "ok"; forecasts: Map<string, HourlyWind[]>; fresh: boolean }
  | { kind: "rate_limited"; retryAfterSec: number };

/**
 * L1 hit → serve with no I/O (not even the rate-limit RPC). Otherwise the
 * rate-limit RPC and the L2 read run together; L2 rows up to 6 h old are
 * served immediately and refreshed after the response. Only spots with no
 * usable L2 row wait on Open-Meteo, and only after the rate limit passes.
 */
async function resolveWind(request: Request, spots: KiteSpot[]): Promise<ResolvedWind> {
  const l1 = peekWindForecastsL1(spots);
  if (l1) return { kind: "ok", forecasts: l1, fresh: true };

  const identity = trustedClientIdentity(request);
  const windLimit = identity.trusted ? WIND_PER_CLIENT_LIMIT : WIND_UNTRUSTED_LIMIT;
  const [rate, served] = await Promise.all([
    consumeRateLimit(`wind:${identity.key}`, windLimit, WIND_WINDOW_MS),
    readServeableWindForecasts(spots, SERVE_STALE_MAX_AGE_MS),
  ]);
  if (!rate.allowed) return { kind: "rate_limited", retryAfterSec: rate.retryAfterSec };

  const forecasts = new Map(served.forecasts);
  const missing = spots.filter((s) => !forecasts.has(s.id));
  if (missing.length > 0) {
    const live = await fetchAllWindForecasts(missing);
    live.forEach((hourly, spotId) => forecasts.set(spotId, hourly));
  }

  if (served.stale.length > 0) {
    const staleSpots = spots.filter((s) => served.stale.includes(s.id));
    runAfterResponse(() => Promise.all(staleSpots.map((s) => refreshOneSpotForecast(s))));
  }
  const fresh = served.stale.length === 0;
  if (fresh) rememberWindForecastsL1(spots, forecasts);
  return { kind: "ok", forecasts, fresh };
}

export async function GET(request: Request) {
  const url = new URL(request.url);
  const params = Object.fromEntries(url.searchParams.entries());
  const parsed = WindQuerySchema.safeParse(params);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "invalid_params", details: parsed.error.flatten().fieldErrors },
      { status: 400 }
    );
  }

  try {
    // O(N) lookups via the module-level Map in spots-db. Skips the
    // 339-spot linear scan the previous getAllSpots+filter shape forced.
    const spots = getSpotsByIds(parsed.data.spotIds);
    if (spots.length !== parsed.data.spotIds.length) {
      return NextResponse.json({ error: "unknown_spot_id" }, { status: 400 });
    }
    const resolved = await resolveWind(request, spots);
    if (resolved.kind === "rate_limited") return rateLimitedResponse(resolved.retryAfterSec);
    const { forecasts, fresh } = resolved;

    // Shared degraded-payload accounting for both response shapes. Empty
    // per-spot forecasts mean the fetch failed for that spot (upstream outage
    // or throttle), not "no wind".
    let populated = 0;
    forecasts.forEach((hourly) => {
      if (hourly.length > 0) populated += 1;
    });
    const allPopulated = populated === parsed.data.spotIds.length;
    // Stale-served or partial payloads get a short browser TTL and no CDN
    // caching, so the background refresh shows up on the next request.
    const cacheControl = allPopulated && fresh ? FULL_CACHE_CONTROL : SHORT_CACHE_CONTROL;

    // Homepage Trending only needs ranking/card aggregates. Returning every
    // hourly point for 40 spots transferred ~1.18 MB on mobile; this response
    // is a few KB and keeps the same server-authoritative calculations.
    if (parsed.data.summary === "1") {
      // Same outage semantics as the full path below: never CDN-cache a dead
      // or partially-dead payload for the full 30-minute window.
      if (populated === 0) {
        return NextResponse.json(
          { error: "forecast_unavailable" },
          { status: 503, headers: { "Cache-Control": "no-store" } },
        );
      }
      const sport = (parsed.data.sport ?? "kite") as SportMode;
      const summaries = Object.fromEntries(
        spots.map((spot) => {
          const hourly = forecasts.get(spot.id) ?? [];
          const summary = summarizeSpotPageWind(hourly, sport, 15, spot.id);
          const wind = scoreWind(hourly, sport);
          const avgGustSpeedKts = hourly.length
            ? hourly.reduce((sum, h) => sum + h.gustSpeedKts, 0) / hourly.length
            : 0;
          return [
            spot.id,
            {
              windScore: wind.score,
              avgWindSpeedKts: summary.avgWindSpeedKts,
              peakWindSpeedKts: summary.peakWindSpeedKts,
              dominantDirection: summary.dominantDirection,
              kiteableDays: summary.kiteableDays,
              totalDays: summary.totalDays,
              kiteableDaysPct: summary.kiteableDaysPct,
              rideableHoursPct: summary.rideableHoursPct,
              windValueStars: summary.windValueStars,
              avgGustSpeedKts,
            },
          ];
        }),
      );
      return NextResponse.json(
        { summaries },
        {
          headers: {
            "Cache-Control": cacheControl,
          },
        },
      );
    }

    // Strip fields no client consumes (temperatureC, precipitationMm). Keep
    // seaTempC: the /wind Water tile reads it.
    const data: Record<string, unknown> = {};
    forecasts.forEach((hourly, spotId) => {
      data[spotId] = hourly.map(
        ({ time, windSpeedKts, windDirectionDeg, gustSpeedKts, isDay, seaTempC }) => ({
          time,
          isDay,
          windSpeedKts,
          windDirectionDeg,
          gustSpeedKts,
          ...(typeof seaTempC === "number" ? { seaTempC } : {}),
        }),
      );
    });

    // Everything empty = upstream outage with no stale fallback available.
    // 503 + no-store: clients show their error state and retry soon, instead
    // of disk-caching a dead payload for 30 minutes (which froze the homepage
    // on "Forecast service unavailable" long after the outage ended).
    if (populated === 0) {
      return NextResponse.json(
        { error: "forecast_unavailable" },
        { status: 503, headers: { "Cache-Control": "no-store" } },
      );
    }

    return NextResponse.json({ forecasts: data }, {
      headers: {
        // Full result: browser-cache 30 min + 30 min SWR (wind updates ~hourly
        // at the source; L2 TTL is the 30-min floor). Partial result (some
        // spots failed even after stale fallback): keep it short so the gaps
        // refill on the next visit rather than sticking for half an hour.
        "Cache-Control": cacheControl,
      },
    });
  } catch (error) {
    console.error("Wind API error:", error instanceof Error ? error.message : "Unknown error");
    return NextResponse.json(
      { error: "Failed to fetch wind data" },
      { status: 500 }
    );
  }
}
