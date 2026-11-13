import { KITE_SPOTS } from "@/lib/spots-data";
import { rankSpotsByClimatology } from "@/lib/scoring";
import { countryMatchesQuery } from "@/lib/country-search";
import type { KiteSpot } from "@/types";
export type SpotsListSportMode = "kite" | "wing" | "windsurf";

export type SpotsListParams = {
  country: string;
  query: string;
  monthIdx: number;
};

export function parseSpotsListSearchParams(
  raw: Record<string, string | string[] | undefined>,
): SpotsListParams {
  const pick = (key: string) => {
    const v = raw[key];
    return typeof v === "string" ? v : "";
  };
  const country = pick("country");
  const query = pick("q").trim().toLowerCase();
  const monthParam = pick("month");
  const n = monthParam ? Number(monthParam) : NaN;
  const monthIdx =
    Number.isInteger(n) && n >= 0 && n <= 11 ? n : new Date().getMonth();
  return { country, query, monthIdx };
}

export function buildSpotsList(
  { country, query, monthIdx }: SpotsListParams,
  sportMode: SpotsListSportMode,
): KiteSpot[] {
  let pool = country ? KITE_SPOTS.filter((s) => s.country === country) : KITE_SPOTS;
  if (query) {
    pool = pool.filter(
      (s) =>
        s.name.toLowerCase().includes(query) ||
        countryMatchesQuery(s.country, query) ||
        s.id.toLowerCase().includes(query) ||
        (s.closestCity?.toLowerCase().includes(query) ?? false),
    );
  }
  return rankSpotsByClimatology(pool, monthIdx + 1, sportMode);
}

export const SPOTS_LIST_MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
] as const;
