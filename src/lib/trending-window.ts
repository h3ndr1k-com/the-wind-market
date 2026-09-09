// src/lib/trending-window.ts
// Single source of truth for WHICH spots the homepage Trending row shows and
// WHAT trip window it prices them for. Both the page (HomeClient) and the
// nightly warm cron (warm-prices-plan) import these, so the priced keys the
// row reads are byte-identical to the keys the cron warms — the row loads
// instantly from cache instead of cascading into live Duffel calls.

import { getTrendingForMonth, type TrendingEntry } from "@/lib/trending-snapshot";

// The row DISPLAYS at most this many destination clusters.
export const TRENDING_COUNT = 10;

// Max destination clusters kept per month in the climatology snapshot
// (scripts/build-trending-snapshot.mjs KEEP_PER_MONTH). Wider than
// TRENDING_COUNT so live 4.5★ filtering and unpriced-airport backfill still
// leave a full row. Must stay ≤ /api/wind MAX_SPOT_IDS (50).
export const TRENDING_POOL_MAX = 40;

// Live wind quality floor for a Trending card. Once summaries hydrate, cards
// below either floor are dropped — prefer a short/empty row over calm clutter.
// null (still loading) passes so the seed row doesn't flash empty before wind
// arrives. Climatology snapshot membership uses a separate, lower pool floor
// in scripts/build-trending-snapshot.mjs.
export const MIN_TRENDING_STARS = 4.5;

// Minimum current avg wind (kts) shown on the spot page's 7-day summary line.
export const MIN_TRENDING_WIND_KTS = 4;

/** True while wind is loading (null) or live stars clear the Trending floor. */
export function passesTrendingWindFloor(score: number | null): boolean {
  return score == null || score >= MIN_TRENDING_STARS;
}

/** True while wind is loading (null) or avg kts clear the Trending floor. */
export function passesTrendingWindKts(kts: number | null): boolean {
  return kts == null || kts >= MIN_TRENDING_WIND_KTS;
}

// Everything here is computed in UTC. The browser (local clock) and the warm
// cron (server clock, UTC on Vercel) both pass the same absolute instant, and
// UTC math makes them agree on the month and the week regardless of timezone —
// so the keys the row reads always equal the keys the cron warmed. (Local math
// would let a Sunday-evening Toronto user pick a different week than the UTC
// server around the Monday boundary.)

function ymdUtc(d: Date): string {
  const m = String(d.getUTCMonth() + 1).padStart(2, "0");
  const day = String(d.getUTCDate()).padStart(2, "0");
  return `${d.getUTCFullYear()}-${m}-${day}`;
}

// UTC calendar-month basis for the snapshot lookup. The set is fixed for the
// whole month and refreshes when the month rolls over ("shows different spots").
export function trendingMonth(today: Date): number {
  return today.getUTCMonth() + 1;
}

// The FULL snapshot pool for `today`'s month (up to 40 clusters, deduped by
// destinationId at build time). The row prices this whole pool and displays
// the top TRENDING_COUNT that resolved a real price — the pool headroom is
// what lets a Dublin visitor still see a full row when the windiest few spots
// have no bookable flights from Dublin. The warm cron pre-prices the whole
// pool for the same reason.
export function trendingEntries(today: Date): TrendingEntry[] {
  return getTrendingForMonth(trendingMonth(today));
}

// Pinned ~30-day-out round-trip window that only advances once a WEEK (anchored
// to the start of `today`'s UTC week), so the price-cache key stays stable all
// week and a daily warm run reliably covers it — no per-day cold gap from a
// rolling today+30 date. depart lands 31-37 days out across the week (inside the
// 180-day inventory horizon).
const WINDOW_OFFSET_DAYS = 38; // from week-start Monday → ≥31 days out even on Sunday
const TRIP_LEN_DAYS = 7;

export function trendingTripWindow(today: Date): {
  depart: string;
  returnDate: string;
} {
  const weekStart = new Date(today);
  weekStart.setUTCHours(0, 0, 0, 0);
  // Monday as week start: getUTCDay() 0=Sun..6=Sat → days since Monday.
  const daysSinceMonday = (weekStart.getUTCDay() + 6) % 7;
  weekStart.setUTCDate(weekStart.getUTCDate() - daysSinceMonday);

  const depart = new Date(weekStart);
  depart.setUTCDate(depart.getUTCDate() + WINDOW_OFFSET_DAYS);
  const ret = new Date(depart);
  ret.setUTCDate(ret.getUTCDate() + TRIP_LEN_DAYS);

  return { depart: ymdUtc(depart), returnDate: ymdUtc(ret) };
}
