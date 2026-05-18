import { HourlyWind, KiteSpot } from "@/types";
import { degreesToCardinal } from "./utils";

export interface DailyWindSummary {
  date: string;
  avgKts: number;
  peakKts: number;
  peakHour: string;
  dominantDirection: string;
  daytimeAvgKts: number;
  precipitationMm: number;
  avgSeaTempC?: number;
  avgAirTempC?: number;
  maxWaveHeightM?: number;
}

const DAYTIME_START = 8;
const DAYTIME_END = 19;

function getHour(iso: string): number {
  return parseInt(iso.slice(11, 13), 10);
}

function getDate(iso: string): string {
  return iso.slice(0, 10);
}

function dominantCardinal(points: HourlyWind[]): string {
  if (points.length === 0) return "n/a";
  const buckets: Record<string, number> = {};
  for (const p of points) {
    const c = degreesToCardinal(p.windDirectionDeg);
    buckets[c] = (buckets[c] ?? 0) + 1;
  }
  return Object.entries(buckets).sort((a, b) => b[1] - a[1])[0][0];
}

export function summarizeForecast(hourly: HourlyWind[]): DailyWindSummary[] {
  const byDate = new Map<string, HourlyWind[]>();
  for (const h of hourly) {
    const d = getDate(h.time);
    if (!byDate.has(d)) byDate.set(d, []);
    byDate.get(d)!.push(h);
  }

  const summaries: DailyWindSummary[] = [];
  for (const [date, points] of byDate) {
    const daytime = points.filter((p) => {
      const hr = getHour(p.time);
      return hr >= DAYTIME_START && hr <= DAYTIME_END;
    });
    const peak = points.reduce((a, b) => (a.windSpeedKts >= b.windSpeedKts ? a : b));
    const avg = points.reduce((s, p) => s + p.windSpeedKts, 0) / points.length;
    const daytimeAvg =
      daytime.length > 0
        ? daytime.reduce((s, p) => s + p.windSpeedKts, 0) / daytime.length
        : avg;
    const precip = points.reduce((s, p) => s + (p.precipitationMm ?? 0), 0);

    const seaTemps = points.map((p) => p.seaTempC).filter((v): v is number => typeof v === "number");
    const airTemps = points.map((p) => p.temperatureC).filter((v): v is number => typeof v === "number");
    const waveHeights = points.map((p) => p.waveHeightM).filter((v): v is number => typeof v === "number");

    summaries.push({
      date,
      avgKts: Math.round(avg * 10) / 10,
      peakKts: peak.windSpeedKts,
      peakHour: peak.time.slice(11, 16),
      dominantDirection: dominantCardinal(daytime.length > 0 ? daytime : points),
      daytimeAvgKts: Math.round(daytimeAvg * 10) / 10,
      precipitationMm: Math.round(precip * 10) / 10,
      avgSeaTempC: seaTemps.length
        ? Math.round((seaTemps.reduce((s, v) => s + v, 0) / seaTemps.length) * 10) / 10
        : undefined,
      avgAirTempC: airTemps.length
        ? Math.round((airTemps.reduce((s, v) => s + v, 0) / airTemps.length) * 10) / 10
        : undefined,
      maxWaveHeightM: waveHeights.length
        ? Math.round(Math.max(...waveHeights) * 10) / 10
        : undefined,
    });
  }
  return summaries;
}

function fmtNumOrUnavail(v: number | undefined, unit: string): string {
  return typeof v === "number" ? `${v}${unit}` : "unavailable";
}

export function buildSpotContext(spot: KiteSpot, hourly: HourlyWind[]): string {
  const summary = summarizeForecast(hourly);
  const today = summary[0];
  const todaySnapshot = today
    ? [
        `Wind today: avg ${today.avgKts}kts, daytime ${today.daytimeAvgKts}kts, peak ${today.peakKts}kts @ ${today.peakHour} from ${today.dominantDirection}`,
        `Water temp today: ${fmtNumOrUnavail(today.avgSeaTempC, "°C")}`,
        `Air temp today: ${fmtNumOrUnavail(today.avgAirTempC, "°C")}`,
        `Wave height today: ${fmtNumOrUnavail(today.maxWaveHeightM, "m (max)")}`,
      ].join("\n")
    : "Today's forecast: unavailable";

  const spotFacts = [
    `Name: ${spot.name}, ${spot.country}`,
    `Coordinates: ${spot.lat.toFixed(3)}, ${spot.lon.toFixed(3)}`,
    `Water: ${spot.conditions.join(", ")}`,
    `Skill levels: ${spot.skillLevels.join(", ")}`,
    `Best months: ${spot.bestMonths.join(", ")}`,
    spot.usableDirections?.length
      ? `Rideable wind directions (wind blows from): ${spot.usableDirections.join(", ")}`
      : "Rideable wind directions: unknown",
    `Nearest airport: ${spot.nearestAirport}`,
    `Description: ${spot.description ?? "(none on file)"}`,
  ].join("\n");

  const forecastTable = summary
    .map((d) => {
      const sea = typeof d.avgSeaTempC === "number" ? ` sea ${d.avgSeaTempC}°C` : "";
      const air = typeof d.avgAirTempC === "number" ? ` air ${d.avgAirTempC}°C` : "";
      const waves = typeof d.maxWaveHeightM === "number" ? ` waves ${d.maxWaveHeightM}m` : "";
      return `${d.date}  avg ${d.avgKts}kts  daytime ${d.daytimeAvgKts}kts  peak ${d.peakKts}kts @ ${d.peakHour}  from ${d.dominantDirection}  rain ${d.precipitationMm}mm${sea}${air}${waves}`;
    })
    .join("\n");

  return `## Spot\n${spotFacts}\n\n## Today's snapshot\n${todaySnapshot}\n\n## 14-day forecast (daily summary)\n${forecastTable}`;
}
