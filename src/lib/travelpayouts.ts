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

interface TpRow {
  price: number;
  transfers?: number;
  return_transfers?: number;
  link?: string;
}

interface TpResponse {
  success?: boolean;
  currency?: string;
  data?: TpRow[];
}

// One Data API call. Returns the parsed rows, or null on auth failure / non-200
// / malformed body. Empty data array → [] (a clean cache miss, not an error).
async function tpPricesForDates(params: Record<string, string>): Promise<TpRow[] | null> {
  if (!TRAVELPAYOUTS_CONFIGURED) return null;
  const url = new URL(`${TP_BASE}/aviasales/v3/prices_for_dates`);
  url.searchParams.set("currency", "usd");
  url.searchParams.set("market", "us"); // North-American market
  url.searchParams.set("sorting", "price");
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);

  let res: Response;
  try {
    res = await fetch(url.toString(), {
      headers: { "X-Access-Token": TOKEN, Accept: "application/json" },
      // Cached/static data — let Next cache the upstream response briefly.
      next: { revalidate: 3600 },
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
