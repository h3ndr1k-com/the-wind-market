import { KiteSpot, HourlyWind, OpenMeteoResponse, OpenMeteoMarineResponse } from "@/types";
import {
  getCachedWindForecasts,
  setCachedWindForecast,
} from "@/lib/wind-cache";

// Three-layer cache:
// 1. In-memory Map below: free same-instance reuse (back-to-back requests
//    on a warm Vercel function). Lost on cold start.
// 2. Supabase L2 cache (wind-cache.ts): survives cold starts; warmed by
//    the /api/cron/warm-wind cron every 30 min. Per-spot granularity.
// 3. Next.js data cache via `fetch(..., { next: { revalidate: 1800 } })`
//    in fetchSpotForecast: per-URL granularity, last-resort save before
//    a true Open-Meteo round-trip.
const CACHE = new Map<string, { data: Map<string, HourlyWind[]>; timestamp: number }>();
const CACHE_TTL = 30 * 60 * 1000; // 30 minutes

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

function parseResponse(response: OpenMeteoResponse): HourlyWind[] {
  const { time, wind_speed_10m, wind_direction_10m, wind_gusts_10m, temperature_2m, precipitation } = response.hourly;
  return time.map((t, i) => ({
    time: t,
    windSpeedKts: Math.round(wind_speed_10m[i] * 10) / 10,
    windDirectionDeg: wind_direction_10m[i],
    gustSpeedKts: Math.round(wind_gusts_10m[i] * 10) / 10,
    temperatureC: temperature_2m ? Math.round(temperature_2m[i]) : undefined,
    precipitationMm: precipitation ? Math.round(precipitation[i] * 10) / 10 : undefined,
  }));
}

function buildForecastUrl(lat: number, lon: number, model: string | null): string {
  const url = new URL("https://api.open-meteo.com/v1/forecast");
  url.searchParams.set("latitude", lat.toString());
  url.searchParams.set("longitude", lon.toString());
  url.searchParams.set("hourly", "wind_speed_10m,wind_direction_10m,wind_gusts_10m,temperature_2m,precipitation");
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
  try {
    const res = await fetch(buildMarineUrl(lat, lon), { next: { revalidate: 1800 } });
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
  // Try a region-specific high-res model first; fall back to Open-Meteo's
  // default blend if the model can't serve this point (outside grid, etc).
  const preferred = selectModel(spot.lat, spot.lon);
  // Run wind and marine fetches in parallel — marine is a separate endpoint
  // and we don't want to double the latency for spots that have both.
  const marinePromise = fetchMarineByTime(spot.lat, spot.lon);

  let wind: HourlyWind[] | null = null;
  try {
    const res = await fetch(buildForecastUrl(spot.lat, spot.lon, preferred), {
      // Next.js data cache: per-URL response cache that survives lambda
      // cold starts. 30-min TTL matches the in-memory Map below; the two
      // layers together give fast same-instance hits AND fast cold starts.
      next: { revalidate: 1800 },
    });
    if (res.ok) {
      const data: OpenMeteoResponse = await res.json();
      // Some models return arrays with all-null values for out-of-grid points —
      // treat that as a soft failure and fall back.
      if (data.hourly?.wind_speed_10m?.some((v) => v !== null && v !== undefined)) {
        wind = parseResponse(data);
      }
    }
  } catch {
    // swallow and fall back
  }

  if (!wind) {
    const res = await fetch(buildForecastUrl(spot.lat, spot.lon, null), {
      next: { revalidate: 1800 },
    });
    if (!res.ok) {
      throw new Error(`Open-Meteo request failed for ${spot.name}: ${res.status}`);
    }
    const data: OpenMeteoResponse = await res.json();
    wind = parseResponse(data);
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

async function fetchBatch(spots: KiteSpot[]): Promise<Map<string, HourlyWind[]>> {
  const results = new Map<string, HourlyWind[]>();
  const promises = spots.map(async (spot) => {
    try {
      const forecast = await fetchSpotForecast(spot);
      results.set(spot.id, forecast);
    } catch (err) {
      console.error(`Failed to fetch forecast for ${spot.name}:`, err instanceof Error ? err.message : "Unknown error");
      results.set(spot.id, []);
    }
  });
  await Promise.all(promises);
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
// NEVER fans out to Open-Meteo. Misses are simply absent from the returned
// map. Used during SSG/ISR render where a live fan-out across hundreds of
// spots would hammer Open-Meteo into 429s; the warm-wind cron keeps L2 hot,
// and the client `useWindData` hook fills any cold gap after hydration.
export async function fetchCachedWindForecasts(
  spots: KiteSpot[]
): Promise<Map<string, HourlyWind[]>> {
  const cacheKey = spots.map((s) => s.id).sort().join(",");
  const cached = CACHE.get(cacheKey);
  if (cached && Date.now() - cached.timestamp < CACHE_TTL) {
    return cached.data;
  }

  const results = new Map<string, HourlyWind[]>();
  try {
    const l2Hits = await getCachedWindForecasts(spots.map((s) => s.id));
    for (const [spotId, hourly] of l2Hits) {
      results.set(spotId, hourly);
    }
  } catch {
    // wind-cache already logs; treat as full miss (empty map).
  }

  // Seed L1 so repeat renders on the same warm instance skip the L2 round-trip.
  CACHE.set(cacheKey, { data: results, timestamp: Date.now() });
  return results;
}

export async function fetchAllWindForecasts(
  spots: KiteSpot[]
): Promise<Map<string, HourlyWind[]>> {
  const cacheKey = spots.map((s) => s.id).sort().join(",");
  const cached = CACHE.get(cacheKey);
  if (cached && Date.now() - cached.timestamp < CACHE_TTL) {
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
  const batchSize = 5;
  for (let i = 0; i < missingSpots.length; i += batchSize) {
    const batch = missingSpots.slice(i, i + batchSize);
    const batchResults = await fetchBatch(batch);
    batchResults.forEach((value, key) => {
      allResults.set(key, value);
      // Fire-and-forget write-through to L2 so the next cold start hits cache.
      if (value.length > 0) {
        setCachedWindForecast(key, value).catch(() => {
          // swallow — already logged inside wind-cache
        });
      }
    });

    // Small delay between batches to be respectful
    if (i + batchSize < missingSpots.length) {
      await new Promise((resolve) => setTimeout(resolve, 200));
    }
  }

  CACHE.set(cacheKey, { data: allResults, timestamp: Date.now() });
  return allResults;
}
