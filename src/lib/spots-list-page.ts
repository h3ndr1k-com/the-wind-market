import type { Metadata } from "next";
import { KITE_SPOTS } from "@/lib/spots-data";
import { rankSpotsByClimatology } from "@/lib/scoring";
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

/** Query params that change the list (filter, search, month). */
export const SPOTS_LIST_FILTER_PARAMS = ["country", "q", "month"] as const;

/**
 * Index the plain /spots list only. A filtered, searched or month-specific
 * list is noindex,follow so its spot links are still crawled; it carries no
 * canonical, because a canonical to /spots next to a noindex can pass the
 * noindex on to /spots. Other params (utm_*, etc.) don't change the list and
 * keep the /spots canonical.
 */
export function spotsListIndexing(
  flat: Record<string, string | undefined>,
): Pick<Metadata, "robots" | "alternates"> {
  const filtered = SPOTS_LIST_FILTER_PARAMS.some((k) => (flat[k] ?? "").trim() !== "");
  return filtered
    ? { robots: { index: false, follow: true } }
    : { alternates: { canonical: "/spots" } };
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
        s.country.toLowerCase().includes(query) ||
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
