import { consumeProviderCall } from "@/lib/provider-budget";
// src/lib/travelpayouts.ts
// SERVER-ONLY: consumes TRAVELPAYOUTS_TOKEN. Never import from a client module.
//
// Layer-2 price source for the deal engine. The Travelpayouts (Aviasales) Data
// API serves CACHED cheapest fares (built from recent real searches, ~48h
// freshness) — fast, free, and correct for a results list. Two reads:
//   - getBaseline(o,d,month)  → "usually $X" typical price for the route+month
//   - getCurrentCached(o,d,…) → cheapest cached quote for the user's fixed dates
// Both return null on a cache miss (many niche spot airports have no data);
// the pricing orchestrator falls back to a live Duffel lookup on miss.
//
// Docs: https://support.travelpayouts.com/hc/en-us/articles/203956163 (Data API)
// Endpoint used: aviasales/v3/prices_for_dates (cheapest cached tickets).

const TP_BASE = "https://api.travelpayouts.com";
const TOKEN = process.env.TRAVELPAYOUTS_TOKEN ?? "";

export const TRAVELPAYOUTS_CONFIGURED = !!TOKEN;

import { wrapTravelpayoutsLink } from "@/lib/affiliate-links";

export interface TpBaseline {
  typicalValue: number;   // representative "usual" round-trip price (USD)
  cheapestSeen: number;   // cheapest cached fare for the route+month (USD)
  currency: string;
}

export interface TpCurrent {
  value: number;          // cheapest cached current quote (USD)
  currency: string;
  numConnections: number; // worst leg's transfers (0 = nonstop)
  ticketLink: string;     // affiliate-wrapped booking link
}

export interface TpRow {
  price: number;
  transfers?: number;
  return_transfers?: number;
  link?: string;
  // ISO datetime ("2026-08-04T10:20:00+03:00") or bare date, per Data API.
  departure_at?: string;
  return_at?: string;
}

interface TpResponse {
  success?: boolean;
  currency?: string;
  data?: TpRow[];
}

// One Data API call. Returns the parsed rows, or null on auth failure / non-200
// / malformed body. Empty data array → [] (a clean cache miss, not an error).
async function tpPricesForDates(
  params: Record<string, string>,
  revalidateSeconds = 3600,
): Promise<TpRow[] | null> {
  if (!TRAVELPAYOUTS_CONFIGURED) return null;
  const url = new URL(`${TP_BASE}/aviasales/v3/prices_for_dates`);
  url.searchParams.set("currency", "usd");
  url.searchParams.set("market", "us"); // North-American market
  url.searchParams.set("sorting", "price");
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);

  if (!await consumeProviderCall("travelpayouts")) return null;
  let res: Response;
  try {
    res = await fetch(url.toString(), {
      headers: { "X-Access-Token": TOKEN, Accept: "application/json" },
      signal: AbortSignal.timeout(8000),
      // Cached/static data — let Next cache the upstream response. Month-level
      // sweeps pass a week; per-date reads keep the 1h default.
      next: { revalidate: revalidateSeconds },
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "unknown";
    console.warn(`[travelpayouts] fetch_exception ${msg}`);
    return null;
  }

  // Auth errors must fail loud — a bad/expired token silently returning no
  // deals would look like "no coverage" forever. 401/403 throw.
  if (res.status === 401 || res.status === 403) {
    throw new Error(`Travelpayouts auth failed (${res.status}) — check TRAVELPAYOUTS_TOKEN`);
  }
  if (!res.ok) {
    console.warn(`[travelpayouts] non_ok ${res.status}`);
    return null;
  }

  const json = (await res.json()) as TpResponse;
  if (!json || json.success === false || !Array.isArray(json.data)) return null;
  return json.data;
}

function median(nums: number[]): number {
  const s = [...nums].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

/**
 * Typical + cheapest round-trip price for a route in a calendar month.
 * `month` is "YYYY-MM" — the Data API accepts a month-level departure_at and
 * returns cached round-trips with assorted return dates, which we aggregate.
 */
export async function getBaseline(
  origin: string,
  dest: string,
  month: string,
): Promise<TpBaseline | null> {
  const rows = await tpPricesForDates({
    origin: origin.toUpperCase(),
    destination: dest.toUpperCase(),
    departure_at: month,
    one_way: "false",
    limit: "30",
    page: "1",
  });
  if (!rows || rows.length === 0) return null;
  const prices = rows.map((r) => r.price).filter((p) => Number.isFinite(p) && p > 0);
  if (prices.length === 0) return null;
  return {
    typicalValue: Math.round(median(prices)),
    cheapestSeen: Math.round(Math.min(...prices)),
    currency: "USD",
  };
}

export interface TpMonthWindow {
  departDate: string;      // YYYY-MM-DD
  returnDate: string;      // YYYY-MM-DD
  value: number;           // round-trip price (USD)
  currency: string;
  numConnections: number;  // worst leg's transfers
  ticketLink: string;      // affiliate-wrapped booking link
}

// Pure row filter for the month sweep, split out for unit tests. Rows arrive
// price-sorted from the API; we keep round-trips matching the requested trip
// length (±tolerance days), departing after `todayYmd`, under the stops cap,
// deduped by departure date (cheapest wins), and return the `max` cheapest.
export function pickMonthWindows(
  rows: TpRow[],
  tripLenDays: number,
  opts: { todayYmd: string; maxStops?: number | null; toleranceDays?: number; max?: number },
): TpMonthWindow[] {
  const tolerance = opts.toleranceDays ?? 2;
  const max = opts.max ?? 3;
  const byDepart = new Map<string, TpMonthWindow>();
  for (const r of rows) {
    if (!Number.isFinite(r.price) || r.price <= 0) continue;
    const depart = r.departure_at?.slice(0, 10);
    const ret = r.return_at?.slice(0, 10);
    if (!depart || !ret || depart <= opts.todayYmd) continue;
    const lenDays = Math.round(
      (Date.parse(`${ret}T00:00:00Z`) - Date.parse(`${depart}T00:00:00Z`)) / 86_400_000,
    );
    if (!Number.isFinite(lenDays) || Math.abs(lenDays - tripLenDays) > tolerance) continue;
    const connections = Math.max(r.transfers ?? 0, r.return_transfers ?? 0);
    if (opts.maxStops != null && connections > opts.maxStops) continue;
    if (byDepart.has(depart)) continue; // price-sorted input: first seen is cheapest
    byDepart.set(depart, {
      departDate: depart,
      returnDate: ret,
      value: Math.round(r.price),
      currency: "USD",
      numConnections: connections,
      ticketLink: r.link ? wrapTravelpayoutsLink(r.link) : "",
    });
  }
  return [...byDepart.values()].sort((a, b) => a.value - b.value).slice(0, max);
}

/**
 * Cheapest bookable trip windows in a calendar month for a route. This is the
 * month-flex primary price source: TP's cached fares carry their real travel
 * dates, so "August, 7 days" resolves to whichever dates are actually cheap
 * for THIS destination rather than a fixed month anchor. Fares are cached
 * data (~48h freshness upstream); we let Next hold the sweep for a week.
 */
export async function getMonthWindows(
  origin: string,
  dest: string,
  month: string, // "YYYY-MM"
  tripLenDays: number,
  maxStops?: number | null,
  toleranceDays = 2,
): Promise<TpMonthWindow[] | null> {
  const rows = await tpPricesForDates(
    {
      origin: origin.toUpperCase(),
      destination: dest.toUpperCase(),
      departure_at: month,
      one_way: "false",
      limit: "100",
      page: "1",
    },
    7 * 24 * 3600,
  );
  if (!rows) return null;
  const todayYmd = new Date().toISOString().slice(0, 10);
  return pickMonthWindows(rows, tripLenDays, {
    todayYmd,
    maxStops,
    toleranceDays,
  });
}

/**
 * Cheapest cached current quote for the user's fixed round-trip dates.
 * Returns null on a cache miss — the orchestrator then tries Duffel live.
 */
export async function getCurrentCached(
  origin: string,
  dest: string,
  departDate: string,
  returnDate?: string,
): Promise<TpCurrent | null> {
  const rows = await tpPricesForDates({
    origin: origin.toUpperCase(),
    destination: dest.toUpperCase(),
    departure_at: departDate,
    ...(returnDate ? { return_at: returnDate } : {}),
    one_way: returnDate ? "false" : "true",
    limit: "1",
    page: "1",
  });
  if (!rows || rows.length === 0) return null;
  const r = rows[0];
  if (!Number.isFinite(r.price) || r.price <= 0) return null;
  const connections = Math.max(r.transfers ?? 0, r.return_transfers ?? 0);
  return {
    value: Math.round(r.price),
    currency: "USD",
    numConnections: connections,
    ticketLink: r.link ? wrapTravelpayoutsLink(r.link) : "",
  };
}
