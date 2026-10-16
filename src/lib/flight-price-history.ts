// src/lib/flight-price-history.ts
// SERVER-ONLY. Logs every flight-price fetch to Supabase + computes rolling
// medians used by deal detection (Phase 03.6).
//
// Public API:
//   - logFlightPrice({...})                       — fire-and-forget insert
//   - getRollingMedian(origin, destination, days) — median amount in window
//   - isDeal(amount, median, sampleCount)         — boolean classifier

import { createServiceClient } from "@/lib/supabase/server";

const TABLE = "flight_price_history";

// Bootstrap-safety: a route with <MIN_SAMPLES_FOR_DEAL historical
// observations doesn't flag deals — the median is too noisy to trust.
// Lowered 5→3 (2026-06-22): at 5, only ~20 of 96 routes ever qualified, so
// both deals-page sorts silently fell back to absolute price. 3 samples
// still absorbs the worst single-point noise while giving ~36 routes a
// usable baseline during the beta-bootstrap period.
export const MIN_SAMPLES_FOR_DEAL = 3;

// Deal threshold: current price <= MEDIAN_DEAL_THRESHOLD × median90d.
// Default 0.7 (30% below median). Env-tunable so user can dial up/down
// without a redeploy.
export const MEDIAN_DEAL_THRESHOLD: number = (() => {
  const env = parseFloat(process.env.MEDIAN_DEAL_THRESHOLD ?? "");
  if (Number.isFinite(env) && env > 0 && env < 1) return env;
  return 0.7;
})();


export interface LogFlightPriceInput {
  origin: string;
  destination: string;
  depart: string;          // YYYY-MM-DD
  returnDate?: string;     // YYYY-MM-DD or undefined for one-way
  adults: number;
  currency: string;
  amount: number;          // numeric, e.g. 342.00
  source: "duffel" | "amadeus" | "mock";
}

// Fire-and-forget. Logs failures but never throws — callers in the
// request path don't have to await this.
export async function logFlightPrice(input: LogFlightPriceInput): Promise<void> {
  // Mock prices pollute the historical median (Amadeus/Duffel never returned
  // them; they're synthesized). Skip the insert in dev so production data
  // stays clean if MOCK ever leaks via a misconfigured env.
  if (input.source === "mock") return;
  try {
    const supabase = createServiceClient();
    const { error } = await supabase.from(TABLE).insert({
      origin: input.origin.toUpperCase(),
      destination: input.destination.toUpperCase(),
      depart: input.depart,
      return_date: input.returnDate ?? null,
      adults: input.adults,
      currency: input.currency.toUpperCase(),
      amount: input.amount,
      source: input.source,
      // fetched_at defaults to now() in the DB
    });
    if (error) {
      console.warn(`[flight-price-history] insert_error msg=${error.message}`);
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : "unknown";
    console.warn(`[flight-price-history] insert_exception msg=${msg}`);
  }
}

// In-memory cache for rolling medians. Recompute on read if older than 1h.
// Key = `${origin}|${destination}|${windowDays}`. Cleared on process restart;
// for a serverless deployment that means per-instance freshness, which is
// fine — the median doesn't move minute-to-minute.
interface MedianCacheEntry {
  median: number | null;   // null = not enough samples
  sampleCount: number;
  computedAt: number;
}
const MEDIAN_CACHE = new Map<string, MedianCacheEntry>();
const MEDIAN_CACHE_TTL = 60 * 60 * 1000; // 1 hour

export interface RollingMedianResult {
  median: number | null;
  sampleCount: number;
}

export async function getRollingMedian(
  origin: string,
  destination: string,
  windowDays: number,
): Promise<RollingMedianResult> {
  const key = `${origin.toUpperCase()}|${destination.toUpperCase()}|${windowDays}`;
  const cached = MEDIAN_CACHE.get(key);
  if (cached && Date.now() - cached.computedAt < MEDIAN_CACHE_TTL) {
    return { median: cached.median, sampleCount: cached.sampleCount };
  }

  try {
    const supabase = createServiceClient();
    const since = new Date(Date.now() - windowDays * 24 * 60 * 60 * 1000).toISOString();
    const { data, error } = await supabase
      .from(TABLE)
      .select("amount")
      .eq("origin", origin.toUpperCase())
      .eq("destination", destination.toUpperCase())
      .eq("currency", "USD")
      .gte("fetched_at", since)
      .neq("source", "mock")
      .order("fetched_at", { ascending: false });

    if (error) {
      console.warn(`[flight-price-history] median_query_error msg=${error.message}`);
      return { median: null, sampleCount: 0 };
    }
    const amounts = (data ?? [])
      .map((r) => parseFloat((r as { amount: string | number }).amount as string))
      .filter((n) => Number.isFinite(n) && n > 0)
      .sort((a, b) => a - b);
    const result = computeMedian(amounts);
    MEDIAN_CACHE.set(key, { ...result, computedAt: Date.now() });
    return result;
  } catch (err) {
    const msg = err instanceof Error ? err.message : "unknown";
    console.warn(`[flight-price-history] median_exception msg=${msg}`);
    return { median: null, sampleCount: 0 };
  }
}

function computeMedian(sortedAmounts: number[]): RollingMedianResult {
  if (sortedAmounts.length === 0) return { median: null, sampleCount: 0 };
  const mid = Math.floor(sortedAmounts.length / 2);
  const median =
    sortedAmounts.length % 2 === 0
      ? (sortedAmounts[mid - 1] + sortedAmounts[mid]) / 2
      : sortedAmounts[mid];
  return { median, sampleCount: sortedAmounts.length };
}

// Returns true when the current price is below MEDIAN_DEAL_THRESHOLD of
// the rolling median AND we have at least MIN_SAMPLES_FOR_DEAL observations.
// Sample-count floor prevents bootstrap false positives (a route with 2
// historical prices, $400 and $600, has median $500 → any price below $350
// would flag — meaningless on 2 data points).
export function isDeal(
  amount: number,
  median: number | null,
  sampleCount: number,
): boolean {
  if (median == null) return false;
  if (sampleCount < MIN_SAMPLES_FOR_DEAL) return false;
  if (!Number.isFinite(amount) || amount <= 0) return false;
  return amount <= MEDIAN_DEAL_THRESHOLD * median;
}

export interface DealInfo {
  median90d: number | null;
  sampleCount: number;
  isDeal: boolean;
  discountPct: number;
}

// Rolling-median lookup + deal classification for one route at a given price.
// Canonical helper shared by the single-route and batch price endpoints so the
// $-value icons and deal border are computed identically on both paths. Never
// throws — a median lookup failure must not fail the price response.
export async function dealInfoFor(
  origin: string,
  destination: string,
  amount: number,
): Promise<DealInfo> {
  try {
    const { median, sampleCount } = await getRollingMedian(origin, destination, 90);
    const flagged = isDeal(amount, median, sampleCount);
    // Only emit a discount once the route has enough history to trust its
    // median. Below the floor the median is a 1–2-point guess, so a "discount"
    // is noise. Clamped to >= 0 so a price at/above typical reads as 0.
    const hasTrustedMedian =
      median != null && median > 0 && sampleCount >= MIN_SAMPLES_FOR_DEAL;
    const discountPct =
      hasTrustedMedian && amount > 0
        ? Math.max(0, Math.round(((median - amount) / median) * 100))
        : 0;
    return { median90d: median, sampleCount, isDeal: flagged, discountPct };
  } catch {
    return { median90d: null, sampleCount: 0, isDeal: false, discountPct: 0 };
  }
}
