import type { HourlyWind, KiteSpot } from "@/types";
import { RIDING_DAY_HOURS } from "@/lib/scoring";

export function selectPeriodHourly(
  hourly: HourlyWind[],
  depart: string | null,
  returnDate: string | null,
): {
  periodHourly?: HourlyWind[];
  periodLabel?: string;
  historicalMonthIdx: number | null;
} {
  if (!depart) return { historicalMonthIdx: null };
  const filtered = hourly.filter((hour) => {
    const date = hour.time.split("T")[0];
    return returnDate && returnDate > depart
      ? date >= depart && date < returnDate
      : date === depart;
  });
  const lastForecastDate = hourly.reduce((last, hour) => {
    const date = hour.time.split("T")[0];
    return date > last ? date : last;
  }, "");
  const historicalMonthIdx = lastForecastDate && depart > lastForecastDate
    ? Number(depart.slice(5, 7)) - 1
    : null;
  const formatDate = (date: string) => new Date(date + "T12:00:00").toLocaleDateString(undefined, {
    month: "short", day: "numeric",
  });
  return {
    periodHourly: filtered,
    periodLabel: returnDate && returnDate !== depart
      ? formatDate(depart) + " – " + formatDate(returnDate)
      : formatDate(depart),
    historicalMonthIdx,
  };
}

export function historicalRidingSummary(spot: KiteSpot, monthIdx: number) {
  const hoursPerDay = spot.kiteableHoursByMonth?.[monthIdx];
  return {
    avgWindKts: spot.meanWindKtsByMonth?.[monthIdx] ?? null,
    hoursPerDay: hoursPerDay ?? null,
    rideableHoursPct: hoursPerDay == null
      ? null
      : Math.round(Math.min(100, (hoursPerDay / RIDING_DAY_HOURS) * 100)),
  };
}
