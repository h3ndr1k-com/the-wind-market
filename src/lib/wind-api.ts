import { parseWindResponse } from "@/lib/wind-validation";
import { KiteSpot, HourlyWind, OpenMeteoResponse, OpenMeteoMarineResponse } from "@/types";
import {
  getCachedWindForecasts,
  getStaleWindForecasts,
  readWindForecastsForServe,
  upsertWindForecastsBatch,
  upsertWindForecastsWarm,
} from "@/lib/wind-cache";
import { createLimiter, createRatePacer, inflightDedupe } from "@/lib/concurrency";

// Two-layer cache:
// 1. In-memory Map below: free same-instance reuse (back-to-back requests
//    on a warm Vercel function). Lost on cold start.
// 2. Supabase L2 cache (wind-cache.ts): survives cold starts; warmed by
//    the warm-wind job (GitHub Actions; /api/cron/warm-wind for manual runs).
//    Per-spot granularity, batched writes.
//
// Deliberately NOT using the Next.js data cache (`next: { revalidate }`) on
// the Open-Meteo fetches: it silently served multi-day-old responses (a
// stale dev fetch-cache entry got written through to L2 as "fresh" during a
// warm run), and its TTL duplicated what L1/L2 already guarantee. Freshness
// has exactly one source of truth now: the two layers above.
const CACHE = new Map<string, { data: Map<string, HourlyWind[]>; timestamp: number; complete: boolean }>();
const CACHE_TTL = 30 * 60 * 1000; // 30 minutes
// Incomplete results (some spots empty after a failed fan-out) are only
// reused briefly — enough to absorb a request burst, short enough that the
// next real visitor retries instead of staring at a 30-min-cached outage.
const INCOMPLETE_CACHE_TTL = 2 * 60 * 1000;
const OPEN_METEO_LIMIT = createLimiter(8);
const IN_FLIGHT = new Map<string, Promise<Map<string, HourlyWind[]>>>();
const SPOT_REFRESH_IN_FLIGHT = new Map<string, Promise<HourlyWind[]>>();
const SPOT_FETCH_IN_FLIGHT = new Map<string, Promise<SpotFetchResult>>();
/** Cap concurrent per-spot Open-Meteo fetches for refresh/warm per instance. */
export const SPOT_REFRESH_CONCURRENCY = 3;
const SPOT_REFRESH_LIMIT = createLimiter(SPOT_REFRESH_CONCURRENCY);
/** Rows per L2 upsert during warm runs (matches wind-cache's write chunk). */
export const WARM_WRITE_BATCH_SIZE = 25;

// Upstream latency guards. Open-Meteo normally answers in <1s; when it's
// degraded, an unbounded await turned /api/wind into a 20s+ hang. Better to
// abort fast and serve the stale-L2 fallback.
const FORECAST_TIMEOUT_MS = 8000;
const MARINE_TIMEOUT_MS = 5000;

/**
 * Open-Meteo free tier: 600 calls/min, 5,000/hour, 10,000/day per IP. The 429
 * body names which one tripped ("Minutely/Hourly/Daily API request limit
 * exceeded"). Warm runs need the scope: a minute limit is worth a short pause,
 * an hour/day limit means stop and let the next scheduled run continue.
 */
export type OpenMeteoLimitScope = "minute" | "hour" | "day";

export class OpenMeteoRateLimitError extends Error {
  constructor(
    readonly scope: OpenMeteoLimitScope,
    readonly reason: string,
  ) {
    super(`Open-Meteo rate limited (${scope}): ${reason}`);
    this.name = "OpenMeteoRateLimitError";
  }
}

export function classifyOpenMeteoLimit(reason: string): OpenMeteoLimitScope {
  if (/daily/i.test(reason)) return "day";
  if (/hourly/i.test(reason)) return "hour";
  // "Minutely …" or an unrecognised body: assume the short limit.
  return "minute";
}

async function rateLimitErrorFrom(res: Response): Promise<OpenMeteoRateLimitError> {
  let reason = "";
  try {
    const body = (await res.json()) as { reason?: unknown };
    if (typeof body?.reason === "string") reason = body.reason;
  } catch {
    // body missing or not JSON
  }
  return new OpenMeteoRateLimitError(classifyOpenMeteoLimit(reason), reason || "HTTP 429");
}

// Optional request pacing for bulk warm runs (off by default: render-path
// refreshes make a handful of calls). Applies to forecast and marine calls.
let pace: (() => Promise<void>) | null = null;

/** Pace all Open-Meteo calls in this process to `perMinute` (null = off). */
export function setOpenMeteoRequestsPerMinute(perMinute: number | null): void {
  pace = perMinute && perMinute > 0 ? createRatePacer(perMinute) : null;
}

async function openMeteoFetch(url: string, timeoutMs: number): Promise<Response> {
  // e2e: the Playwright dev server runs with this set so server-side wind
  // never comes from the real API. Otherwise a test that lets /api/wind
  // through fills the shared in-memory cache with live data, and a later
  // test's spot page renders real wind instead of its fixture (only on CI,
  // which has internet).
  if (process.env.WIND_PROVIDER_OFFLINE === "1") {
    throw new Error("Open-Meteo disabled (WIND_PROVIDER_OFFLINE=1)");
  }
  if (pace) await pace();
  return fetch(url, { cache: "no-store", signal: AbortSignal.timeout(timeoutMs) });
}

// Marine data is optional. After a marine 429 we stop asking for a while so
// the shared quota goes to wind, which the product cannot do without.
let marineDisabledUntil = 0;
const MARINE_PAUSE_MS: Record<OpenMeteoLimitScope, number> = {
  minute: 2 * 60 * 1000,
  hour: 60 * 60 * 1000,
  day: 6 * 60 * 60 * 1000,
};

function isComplete(data: Map<string, HourlyWind[]>, spots: KiteSpot[]): boolean {
  return spots.every((s) => (data.get(s.id)?.length ?? 0) > 0);
}

function cacheTtlFor(entry: { timestamp: number; complete: boolean }): number {
  return entry.complete ? CACHE_TTL : INCOMPLETE_CACHE_TTL;
}

/**
 * Picks the best-resolution Open-Meteo model for a given lat/lon.
 *
 * Default `best_match` is a global GFS-based blend (~25km grid, what Open-Meteo
 * serves when no model is specified). Regional high-res models are dramatically
 * more accurate for coastal wind:
 *   - HRRR: NOAA, 3km, continental USA + southern Canada + northern Mexico
 *   - ICON-D2: DWD, 2km, central/western Europe
 *   - ICON-EU: DWD, 7km, extended Europe
 *   - ECMWF IFS 0.25°: ECMWF, 25km global, generally more accurate than GFS
 *
 * `best_match` already internally blends these when available, but we name
 * specific models to (a) lock in behavior and (b) fall back deterministically
 * if Open-Meteo's routing changes. If a specific model errors (happens when a
 * lat/lon is outside the model's grid), callers retry with `best_match`.
 */
function selectModel(lat: number, lon: number): string {
  // HRRR: ~25N-50N, 125W-65W (CONUS + a bit)
  if (lat >= 25 && lat <= 50 && lon >= -125 && lon <= -65) return "gfs_hrrr";
  // ICON-D2: ~43N-58N, 2E-20E (DACH + neighbors, highest-res kite-relevant coverage in Europe)
  if (lat >= 43 && lat <= 58 && lon >= 2 && lon <= 20) return "icon_d2";
  // ICON-EU: wider Europe — but clamp to lon >= -2 to exclude the Atlantic fringe
  // (Ireland, UK, Portugal, western France) where ICON-EU systematically underestimates
  // maritime wind. Confirmed: ICON-EU returned 2 kts for Dublin while best_match/ECMWF
  // returned 7 kts avg. Atlantic fringe spots fall through to ECMWF below.
  if (lat >= 29 && lat <= 70 && lon >= -2 && lon <= 45) return "icon_eu";
  // Everywhere else (incl. UK/Ireland, Atlantic coast, Canary Islands, Americas):
  // ECMWF — more accurate than ICON-EU for maritime climates, solid globally.
  return "ecmwf_ifs025";
}

// Sanity check that a forecast actually starts near "now". Open-Meteo always
// returns from the current day, so a payload whose first hour is >48h old
// came from some cache layer gone wrong — writing it to L2 as fresh poisoned
// the app with days-old wind once (dev fetch-cache incident, 2026-07-03).
// Times are spot-local without zone info; the ±1-day slack covers that.
function isFreshPayload(wind: HourlyWind[]): boolean {
  const first = wind[0]?.time;
  if (!first) return false;
  const start = new Date(`${first.slice(0, 10)}T00:00:00Z`).getTime();
  if (Number.isNaN(start)) return false;
  return Date.now() - start < 48 * 60 * 60 * 1000;
}

function buildForecastUrl(lat: number, lon: number, model: string | null): string {
  const url = new URL("https://api.open-meteo.com/v1/forecast");
  url.searchParams.set("latitude", lat.toString());
  url.searchParams.set("longitude", lon.toString());
  url.searchParams.set("hourly", "wind_speed_10m,wind_direction_10m,wind_gusts_10m,temperature_2m,precipitation,is_day");
  url.searchParams.set("wind_speed_unit", "kn");
  url.searchParams.set("forecast_days", "14");
  // Spot-local times: `h.time` is "YYYY-MM-DDTHH:mm" in the spot's local zone.
  // All downstream code filters daytime by splitting the hour out of the string,
  // so this is the correct zone — using "UTC" previously mis-filtered daytime
  // for any spot more than ~1h offset from UTC (Americas, Asia, Oceania).
  url.searchParams.set("timezone", "auto");
  if (model) url.searchParams.set("models", model);
  return url.toString();
}

function buildMarineUrl(lat: number, lon: number): string {
  const url = new URL("https://marine-api.open-meteo.com/v1/marine");
  url.searchParams.set("latitude", lat.toString());
  url.searchParams.set("longitude", lon.toString());
  url.searchParams.set("hourly", "sea_surface_temperature,wave_height");
  url.searchParams.set("forecast_days", "14");
  url.searchParams.set("timezone", "auto");
  return url.toString();
}

// Marine data is unavailable for inland lake spots and some coastal points
// outside the model grid. Returns null on any failure — callers treat that as
// "we don't have water temp / wave height for this spot" rather than retrying.
async function fetchMarineByTime(
  lat: number,
  lon: number
): Promise<Map<string, { seaTempC?: number; waveHeightM?: number }> | null> {
  if (Date.now() < marineDisabledUntil) return null;
  try {
    const res = await openMeteoFetch(buildMarineUrl(lat, lon), MARINE_TIMEOUT_MS);
    if (res.status === 429) {
      const err = await rateLimitErrorFrom(res);
      marineDisabledUntil = Date.now() + MARINE_PAUSE_MS[err.scope];
      console.warn(`[wind-api] marine_rate_limited scope=${err.scope} reason=${err.reason}`);
      return null;
    }
    if (!res.ok) return null;
    const data: OpenMeteoMarineResponse = await res.json();
    const { time, sea_surface_temperature, wave_height } = data.hourly ?? {};
    if (!time) return null;
    const byTime = new Map<string, { seaTempC?: number; waveHeightM?: number }>();
    for (let i = 0; i < time.length; i++) {
      const sst = sea_surface_temperature?.[i];
      const wh = wave_height?.[i];
      byTime.set(time[i], {
        seaTempC: sst == null ? undefined : Math.round(sst * 10) / 10,
        waveHeightM: wh == null ? undefined : Math.round(wh * 10) / 10,
      });
    }
    return byTime;
  } catch {
    return null;
  }
}

async function fetchSpotForecast(spot: KiteSpot): Promise<HourlyWind[]> {
  return OPEN_METEO_LIMIT(() => fetchSpotForecastUncapped(spot));
}

async function fetchSpotForecastUncapped(spot: KiteSpot): Promise<HourlyWind[]> {
  // Try a region-specific high-res model first; fall back to Open-Meteo's
  // default blend if the model can't serve this point (outside grid, etc).
  const preferred = selectModel(spot.lat, spot.lon);
  // Run wind and marine fetches in parallel — marine is a separate endpoint
  // and we don't want to double the latency for spots that have both.
  const marinePromise = fetchMarineByTime(spot.lat, spot.lon);

  let wind: HourlyWind[] | null = null;
  try {
    const res = await openMeteoFetch(
      buildForecastUrl(spot.lat, spot.lon, preferred),
      FORECAST_TIMEOUT_MS,
    );
    // A 429 is not a model problem: falling back to best_match would only
    // spend a second call against the same exhausted quota.
    if (res.status === 429) throw await rateLimitErrorFrom(res);
    if (res.ok) {
      const data: OpenMeteoResponse = await res.json();
      // Some models return arrays with all-null values for out-of-grid points —
      // treat that as a soft failure and fall back.
      if (data.hourly?.wind_speed_10m?.some((v) => v !== null && v !== undefined)) {
        wind = parseWindResponse(data);
      }
    }
  } catch (err) {
    if (err instanceof OpenMeteoRateLimitError) {
      await marinePromise;
      throw err;
    }
    // otherwise swallow and fall back
  }

  if (!wind) {
    const res = await openMeteoFetch(
      buildForecastUrl(spot.lat, spot.lon, null),
      FORECAST_TIMEOUT_MS,
    );
    if (res.status === 429) {
      await marinePromise;
      throw await rateLimitErrorFrom(res);
    }
    if (!res.ok) {
      throw new Error(`Open-Meteo request failed for ${spot.name}: ${res.status}`);
    }
    const data: OpenMeteoResponse = await res.json();
    wind = parseWindResponse(data);
  }

  const marine = await marinePromise;
  if (marine) {
    for (const h of wind) {
      const m = marine.get(h.time);
      if (m) {
        h.seaTempC = m.seaTempC;
        h.waveHeightM = m.waveHeightM;
      }
    }
  }
  return wind;
}

export interface SpotFetchResult {
  hourly: HourlyWind[];
  /** Set when Open-Meteo answered 429 for this spot's wind request. */
  rateLimited?: OpenMeteoLimitScope;
}

/** Fetch + validate one spot's forecast. hourly is [] on any failure (logged). */
async function fetchValidatedSpotForecast(spot: KiteSpot): Promise<SpotFetchResult> {
  return SPOT_REFRESH_LIMIT(async () => {
    try {
      const forecast = await fetchSpotForecast(spot);
      if (!isFreshPayload(forecast)) {
        throw new Error(`stale payload (starts ${forecast[0]?.time ?? "empty"})`);
      }
      return { hourly: forecast };
    } catch (err) {
      console.error(
        `Failed to fetch forecast for ${spot.name}:`,
        err instanceof Error ? err.message : "Unknown error",
      );
      return err instanceof OpenMeteoRateLimitError
        ? { hourly: [], rateLimited: err.scope }
        : { hourly: [] };
    }
  });
}

/**
 * Fetch one spot's forecast WITHOUT writing L2, deduped per spot per
 * instance: concurrent callers for the same spot share one Open-Meteo
 * request. `owner` is true only for the caller that started the fetch —
 * only that caller should persist the row, so overlapping requests don't
 * write it twice. Warm callers buffer owned rows (WindWriteBuffer).
 */
export async function fetchSpotForecastShared(
  spot: KiteSpot,
): Promise<SpotFetchResult & { owner: boolean }> {
  const existing = SPOT_FETCH_IN_FLIGHT.get(spot.id);
  if (existing) return { ...(await existing), owner: false };
  const pending = fetchValidatedSpotForecast(spot).finally(() => {
    if (SPOT_FETCH_IN_FLIGHT.get(spot.id) === pending) {
      SPOT_FETCH_IN_FLIGHT.delete(spot.id);
    }
  });
  SPOT_FETCH_IN_FLIGHT.set(spot.id, pending);
  return { ...(await pending), owner: true };
}

/** Single-spot refresh + immediate L2 write (render-path background refresh). */
export async function refreshOneSpotForecast(spot: KiteSpot): Promise<HourlyWind[]> {
  return inflightDedupe(SPOT_REFRESH_IN_FLIGHT, spot.id, async () => {
    const { hourly, owner } = await fetchSpotForecastShared(spot);
    if (owner && hourly.length > 0) {
      await upsertWindForecastsBatch([{ spotId: spot.id, hourly }]);
    }
    return hourly;
  });
}

/**
 * Collects fetched forecasts and writes them WARM_WRITE_BATCH_SIZE rows per
 * upsert (one request/transaction instead of one per spot). Call flush() at
 * the end of a run so the tail is persisted.
 *
 * mode "warm" (bulk jobs): drains run one after another through
 * upsertWindForecastsWarm, and `written`/`failed` count rows the database
 * actually accepted/rejected. Default mode: parallel fire-and-forget drains
 * via upsertWindForecastsBatch; `written` counts rows queued.
 */
export class WindWriteBuffer {
  private pending: Array<{ spotId: string; hourly: HourlyWind[] }> = [];
  private writes: Promise<void>[] = [];
  private chain: Promise<void> = Promise.resolve();
  written = 0;
  failed = 0;

  constructor(
    private readonly batchSize = WARM_WRITE_BATCH_SIZE,
    private readonly mode: "default" | "warm" = "default",
  ) {}

  add(spotId: string, hourly: HourlyWind[]): void {
    if (hourly.length === 0) return;
    this.pending.push({ spotId, hourly });
    if (this.pending.length >= this.batchSize) this.drain();
  }

  private drain(): void {
    if (this.pending.length === 0) return;
    const rows = this.pending;
    this.pending = [];
    if (this.mode === "warm") {
      this.chain = this.chain.then(async () => {
        try {
          const res = await upsertWindForecastsWarm(rows);
          this.written += res.written;
          this.failed += res.failed;
        } catch (err) {
          this.failed += rows.length;
          console.warn(
            `[wind-api] warm_write_exception count=${rows.length} msg=${err instanceof Error ? err.message : "unknown"}`,
          );
        }
      });
      return;
    }
    this.written += rows.length;
    this.writes.push(upsertWindForecastsBatch(rows));
  }

  async flush(): Promise<void> {
    this.drain();
    await this.chain;
    const writes = this.writes;
    this.writes = [];
    await Promise.all(writes);
  }
}

/** Fire-and-forget: at most one in-flight refresh per spot per instance. */
export function scheduleBackgroundWindRefresh(spots: KiteSpot[]): void {
  const seen = new Set<string>();
  for (const spot of spots) {
    if (seen.has(spot.id)) continue;
    seen.add(spot.id);
    void refreshOneSpotForecast(spot);
  }
}

async function fetchBatch(
  spots: KiteSpot[],
  writer: WindWriteBuffer,
): Promise<Map<string, HourlyWind[]>> {
  const results = new Map<string, HourlyWind[]>();
  const fetched = await Promise.all(
    spots.map((spot) => fetchSpotForecastShared(spot)),
  );
  spots.forEach((spot, i) => {
    const { hourly, owner } = fetched[i] ?? { hourly: [], owner: false };
    results.set(spot.id, hourly);
    if (owner) writer.add(spot.id, hourly);
  });
  return results;
}

// Minutes since the in-memory forecast cache was last filled for this spot set.
// Returns null when there's no cache entry yet (e.g. first request after cold start).
// Used by Wind AI to render an honest "Updated N min ago" source footer.
export function getForecastCacheAgeMin(spots: KiteSpot[]): number | null {
  const cacheKey = spots.map((s) => s.id).sort().join(",");
  const cached = CACHE.get(cacheKey);
  if (!cached) return null;
  return Math.floor((Date.now() - cached.timestamp) / 60000);
}

// Cache-only read: L1 (in-memory) then L2 (Supabase wind_forecast_cache).
// NEVER fans out to Open-Meteo on the await path. Serves stale L2 rows when
// fresh TTL expired. Optionally schedules deduped background refresh per spot.
export async function fetchCachedWindForecasts(
  spots: KiteSpot[],
  options?: { backgroundRefresh?: boolean; maxBackgroundRefreshes?: number },
): Promise<Map<string, HourlyWind[]>> {
  const backgroundRefresh = options?.backgroundRefresh ?? true;
  const maxBackgroundRefreshes =
    options?.maxBackgroundRefreshes ??
    (spots.length <= 8 ? spots.length : 0);
  const cacheKey = spots.map((s) => s.id).sort().join(",");
  const cached = CACHE.get(cacheKey);
  if (cached && Date.now() - cached.timestamp < cacheTtlFor(cached)) {
    return cached.data;
  }

  const results = new Map<string, HourlyWind[]>();
  try {
    const served = await readWindForecastsForServe(spots.map((s) => s.id));
    for (const [spotId, hourly] of served.forecasts) {
      results.set(spotId, hourly);
    }
    if (backgroundRefresh && maxBackgroundRefreshes > 0 && served.needsRefresh.length > 0) {
      const byId = new Map(spots.map((s) => [s.id, s]));
      const toRefresh = served.needsRefresh
        .slice(0, maxBackgroundRefreshes)
        .map((id) => byId.get(id))
        .filter((s): s is KiteSpot => !!s);
      scheduleBackgroundWindRefresh(toRefresh);
    }
  } catch {
    // wind-cache already logs; treat as full miss (empty map).
  }

  // Cache-only misses must not suppress the following client live fetch.
  if (isComplete(results, spots)) {
    CACHE.set(cacheKey, { data: results, timestamp: Date.now(), complete: true });
  } else if (results.size > 0) {
    CACHE.set(cacheKey, {
      data: results,
      timestamp: Date.now(),
      complete: false,
    });
  }
  return results;
}

function windCacheKey(spots: KiteSpot[]): string {
  return spots.map((s) => s.id).sort().join(",");
}

/**
 * L1-only read for request paths that must stay cheap: the fresh, complete
 * in-memory forecasts for exactly this spot set, or null. No I/O.
 */
export function peekWindForecastsL1(spots: KiteSpot[]): Map<string, HourlyWind[]> | null {
  const cached = CACHE.get(windCacheKey(spots));
  if (!cached || !cached.complete) return null;
  return Date.now() - cached.timestamp < cacheTtlFor(cached) ? cached.data : null;
}

/** Store a complete, fresh result under this spot set's L1 key. */
export function rememberWindForecastsL1(
  spots: KiteSpot[],
  data: Map<string, HourlyWind[]>,
): void {
  if (!isComplete(data, spots)) return;
  CACHE.set(windCacheKey(spots), { data, timestamp: Date.now(), complete: true });
}

/**
 * Stale-while-revalidate L2 read: serves rows up to `staleMaxAgeMs` old and
 * reports which served spots are past their fresh TTL (`stale`). Spots with
 * no row inside that window are absent from `forecasts`. Never calls
 * Open-Meteo; callers decide whether to fan out for the gaps.
 */
export async function readServeableWindForecasts(
  spots: KiteSpot[],
  staleMaxAgeMs: number,
): Promise<{ forecasts: Map<string, HourlyWind[]>; stale: string[] }> {
  try {
    const served = await readWindForecastsForServe(
      spots.map((s) => s.id),
      staleMaxAgeMs,
    );
    const forecasts = new Map(
      [...served.forecasts].filter(([, hourly]) => hourly.length > 0),
    );
    const stale = served.needsRefresh.filter((id) => forecasts.has(id));
    return { forecasts, stale };
  } catch {
    return { forecasts: new Map(), stale: [] };
  }
}

export async function fetchAllWindForecasts(
  spots: KiteSpot[],
): Promise<Map<string, HourlyWind[]>> {
  const cacheKey = spots.map((s) => s.id).sort().join(",");
  return inflightDedupe(IN_FLIGHT, cacheKey, () => fetchAllWindForecastsWork(spots, cacheKey));
}

async function fetchAllWindForecastsWork(
  spots: KiteSpot[],
  cacheKey: string,
): Promise<Map<string, HourlyWind[]>> {
  const cached = CACHE.get(cacheKey);
  if (cached && Date.now() - cached.timestamp < cacheTtlFor(cached)) {
    return cached.data;
  }

  const allResults = new Map<string, HourlyWind[]>();

  // L2 — check Supabase wind_forecast_cache for any pre-warmed entries
  // before fanning out to Open-Meteo. Skip silently if Supabase isn't
  // configured (dev without credentials) or returns empty.
  let l2Hits = new Map<string, HourlyWind[]>();
  try {
    l2Hits = await getCachedWindForecasts(spots.map((s) => s.id));
  } catch {
    // wind-cache already logs; treat as full miss.
  }
  for (const [spotId, hourly] of l2Hits) {
    allResults.set(spotId, hourly);
  }

  // Only fan out to Open-Meteo for spots not already populated from L2.
  const missingSpots = spots.filter((s) => !allResults.has(s.id));
  if (missingSpots.length > 0) {
    const batchSize = 5;
    const writer = new WindWriteBuffer();
    for (let i = 0; i < missingSpots.length; i += batchSize) {
      const batch = missingSpots.slice(i, i + batchSize);
      const batchResults = await fetchBatch(batch, writer);
      batchResults.forEach((value, key) => {
        allResults.set(key, value);
      });

      if (i + batchSize < missingSpots.length) {
        await new Promise((resolve) => setTimeout(resolve, 200));
      }
    }
    await writer.flush();
  }

  // Disaster fallback: spots the live fan-out couldn't fill (Open-Meteo down,
  // rate-limited, or timed out) get their most recent expired L2 entry instead
  // of an empty array. A stale forecast beats "Forecast service unavailable";
  // NOT written back to L2 so it can't masquerade as fresh.
  const failedIds = spots
    .filter((s) => (allResults.get(s.id)?.length ?? 0) === 0)
    .map((s) => s.id);
  if (failedIds.length > 0) {
    const stale = await getStaleWindForecasts(failedIds);
    for (const [spotId, hourly] of stale) {
      allResults.set(spotId, hourly);
    }
    if (stale.size > 0) {
      console.warn(
        `[wind-api] stale_fallback served=${stale.size}/${failedIds.length} spots`,
      );
    }
  }

  CACHE.set(cacheKey, {
    data: allResults,
    timestamp: Date.now(),
    complete: isComplete(allResults, spots),
  });
  return allResults;
}

/** Test hook: clear per-spot refresh dedupe state. */
export function resetWindRefreshStateForTests(): void {
  SPOT_REFRESH_IN_FLIGHT.clear();
  SPOT_FETCH_IN_FLIGHT.clear();
  marineDisabledUntil = 0;
  pace = null;
}

export function countSpotRefreshesInFlightForTests(): number {
  return SPOT_REFRESH_IN_FLIGHT.size;
}
