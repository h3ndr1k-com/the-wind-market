import { KiteSpot } from "@/types";
import { isClimatologyKiteable } from "@/lib/scoring";

export type CountryMetric = "meanWindKts" | "kiteableHours";

export interface CountryEntry {
  country: string;
  /** Chip value for the selected month (kts or hours/day depending on metric). */
  scoreForMonth: number;
  metric: CountryMetric;
  /** Always kiteable hours/day among kiteable spots — used for ranking. */
  rankHoursPerDay: number;
  spotCount: number;
  peakMonth: number;
  peakValue: number;
  topSpotNames: string[];
  /** 12-value seasonality curve in the same units as `metric`. */
  monthlySeries: number[];
}

function avgFinite(values: number[]): number | null {
  const finite = values.filter((v) => Number.isFinite(v));
  if (!finite.length) return null;
  return finite.reduce((a, b) => a + b, 0) / finite.length;
}

function monthlyAverage(
  spots: KiteSpot[],
  pick: (s: KiteSpot, m: number) => number | undefined,
): number[] {
  const series: number[] = [];
  for (let m = 0; m < 12; m++) {
    const avg = avgFinite(spots.map((s) => pick(s, m) ?? NaN));
    series.push(avg ?? 0);
  }
  return series;
}

function peakFromSeries(series: number[]): { peakMonth: number; peakValue: number } {
  let peakMonth = 1;
  let peakValue = -Infinity;
  series.forEach((v, i) => {
    if (v > peakValue) {
      peakValue = v;
      peakMonth = i + 1;
    }
  });
  return { peakMonth, peakValue };
}

/**
 * Group spots by country for the homepage "Best wind by month" Countries view.
 *
 * Gate: ≥1 spot must pass `isClimatologyKiteable` for the month (same as /deals).
 * Ranking: always by kiteable hours/day among those kiteable spots (comparable
 * across countries whether or not mean wind is enriched).
 * Chip: prefer mean daytime wind when a kiteable spot carries it; otherwise
 * show kiteable hours so countries like New Zealand still surface.
 */
export function aggregateByCountry(spots: KiteSpot[], month: number): CountryEntry[] {
  const idx = month - 1;

  const buckets = new Map<string, KiteSpot[]>();
  for (const s of spots) {
    const arr = buckets.get(s.country) ?? [];
    arr.push(s);
    buckets.set(s.country, arr);
  }

  const entries: CountryEntry[] = [];
  for (const [country, list] of buckets) {
    const kiteable = list.filter((s) => isClimatologyKiteable(s, idx));
    if (kiteable.length === 0) continue;

    const rankHoursPerDay = avgFinite(
      kiteable.map((s) => s.kiteableHoursByMonth?.[idx] ?? NaN),
    );
    if (rankHoursPerDay == null) continue;

    const withMean = kiteable.filter((s) =>
      Number.isFinite(s.meanWindKtsByMonth?.[idx]),
    );

    if (withMean.length > 0) {
      const scoreForMonth = avgFinite(
        withMean.map((s) => s.meanWindKtsByMonth![idx]),
      );
      if (scoreForMonth == null) continue;

      const monthlySeries = monthlyAverage(
        withMean,
        (s, m) => s.meanWindKtsByMonth?.[m],
      );
      const { peakMonth, peakValue } = peakFromSeries(monthlySeries);
      const topSpotNames = [...kiteable]
        .sort(
          (a, b) =>
            (b.kiteableHoursByMonth?.[idx] ?? 0) -
            (a.kiteableHoursByMonth?.[idx] ?? 0),
        )
        .slice(0, 3)
        .map((s) => s.name);

      entries.push({
        country,
        scoreForMonth,
        metric: "meanWindKts",
        rankHoursPerDay,
        spotCount: kiteable.length,
        peakMonth,
        peakValue,
        topSpotNames,
        monthlySeries,
      });
      continue;
    }

    const monthlySeries = monthlyAverage(
      kiteable,
      (s, m) => s.kiteableHoursByMonth?.[m],
    );
    const { peakMonth, peakValue } = peakFromSeries(monthlySeries);
    const topSpotNames = [...kiteable]
      .sort(
        (a, b) =>
          (b.kiteableHoursByMonth?.[idx] ?? 0) -
          (a.kiteableHoursByMonth?.[idx] ?? 0),
      )
      .slice(0, 3)
      .map((s) => s.name);

    entries.push({
      country,
      scoreForMonth: rankHoursPerDay,
      metric: "kiteableHours",
      rankHoursPerDay,
      spotCount: kiteable.length,
      peakMonth,
      peakValue,
      topSpotNames,
      monthlySeries,
    });
  }

  entries.sort((a, b) => b.rankHoursPerDay - a.rankHoursPerDay);
  return entries;
}
