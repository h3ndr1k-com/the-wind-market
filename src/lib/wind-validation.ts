import type { HourlyWind, OpenMeteoResponse } from "@/types";

function finite(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}
export function validWindHour(hour: HourlyWind): boolean {
  return /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(hour.time)
    && Number.isFinite(Date.parse(hour.time))
    && finite(hour.windSpeedKts) && hour.windSpeedKts >= 0
    && finite(hour.gustSpeedKts) && hour.gustSpeedKts >= 0
    && finite(hour.windDirectionDeg) && hour.windDirectionDeg >= 0 && hour.windDirectionDeg <= 360;
}
export function validWindForecast(value: unknown): value is HourlyWind[] {
  return Array.isArray(value) && value.length > 0 && value.every(h => h && validWindHour(h));
}

/** Missing wind is unknown, never zero. Reject incomplete models and try the fallback. */
export function parseWindResponse(response: OpenMeteoResponse): HourlyWind[] {
  const h = response?.hourly;
  if (!h || !Array.isArray(h.time) || h.time.length === 0) throw new Error("empty forecast");
  const result = h.time.map((time, i) => ({
    time,
    windSpeedKts: h.wind_speed_10m?.[i],
    gustSpeedKts: h.wind_gusts_10m?.[i],
    windDirectionDeg: h.wind_direction_10m?.[i],
    isDay: h.is_day?.[i] === 1 ? true : h.is_day?.[i] === 0 ? false : undefined,
    temperatureC: finite(h.temperature_2m?.[i]) ? Math.round(h.temperature_2m![i]) : undefined,
    precipitationMm: finite(h.precipitation?.[i]) ? h.precipitation![i] : undefined,
  }));
  if (!validWindForecast(result)) throw new Error("invalid forecast values");
  return result.map(h => ({ ...h, windSpeedKts: Math.round(h.windSpeedKts * 10) / 10,
    gustSpeedKts: Math.round(h.gustSpeedKts * 10) / 10 }));
}
