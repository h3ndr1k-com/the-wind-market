import { KiteSpot, HourlyWind, OpenMeteoResponse } from "@/types";

const CACHE = new Map<string, { data: Map<string, HourlyWind[]>; timestamp: number }>();
const CACHE_TTL = 30 * 60 * 1000; // 30 minutes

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

async function fetchSpotForecast(spot: KiteSpot): Promise<HourlyWind[]> {
  const url = new URL("https://api.open-meteo.com/v1/forecast");
  url.searchParams.set("latitude", spot.lat.toString());
  url.searchParams.set("longitude", spot.lon.toString());
  url.searchParams.set("hourly", "wind_speed_10m,wind_direction_10m,wind_gusts_10m,temperature_2m,precipitation");
  url.searchParams.set("wind_speed_unit", "kn");
  url.searchParams.set("forecast_days", "16");
  url.searchParams.set("timezone", "UTC");

  const res = await fetch(url.toString());
  if (!res.ok) {
    throw new Error(`Open-Meteo request failed for ${spot.name}: ${res.status}`);
  }
  const data: OpenMeteoResponse = await res.json();
  return parseResponse(data);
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

export async function fetchAllWindForecasts(
  spots: KiteSpot[]
): Promise<Map<string, HourlyWind[]>> {
  const cacheKey = spots.map((s) => s.id).sort().join(",");
  const cached = CACHE.get(cacheKey);
  if (cached && Date.now() - cached.timestamp < CACHE_TTL) {
    return cached.data;
  }

  const allResults = new Map<string, HourlyWind[]>();
  const batchSize = 5;

  for (let i = 0; i < spots.length; i += batchSize) {
    const batch = spots.slice(i, i + batchSize);
    const batchResults = await fetchBatch(batch);
    batchResults.forEach((value, key) => allResults.set(key, value));

    // Small delay between batches to be respectful
    if (i + batchSize < spots.length) {
      await new Promise((resolve) => setTimeout(resolve, 200));
    }
  }

  CACHE.set(cacheKey, { data: allResults, timestamp: Date.now() });
  return allResults;
}
