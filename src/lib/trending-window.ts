// src/lib/trending-window.ts
// Trip window + climatology candidate pool shared by homepage Trending and
// the nightly warm-prices cron. Homepage *display* ranking is live 10 kt
// (loadHomepageTrendingCards); this file stays the priced-key contract.

import { getBestSeasonLabel } from "@/lib/best-season";
import { getSpotsByIds } from "@/lib/spots-db";
import {
  getTrendingForMonth,
  type TrendingEntry,
} from "@/lib/trending-snapshot";
import type { TrendingLiveCard } from "@/lib/trending-rank";

// The row DISPLAYS at most this many destination clusters.
export const TRENDING_COUNT = 16;

// Target card count when enough worldwide ≥10 kt data exists. Short of this,
// homepage Trending keeps cold-filling and uses a short incomplete memo TTL
// (no sub-floor / climatology dummies — honest-empty only below 10 kt).
export const TRENDING_MIN_DISPLAY = 10;

// Relaxed Wind Value floor used only to backfill when fewer than
// TRENDING_MIN_DISPLAY spots clear MIN_TRENDING_STARS (live /api/trending).
// Homepage Trending does not use this — no 3.2★ / sub-floor dummies.
export const TRENDING_BACKFILL_MIN_STARS = 3;

// Homepage Trending: only show spots whose today live daytime mean is ≥ this.
export const MIN_TRENDING_TODAY_KTS = 10;

// Max destination clusters kept per month in the climatology snapshot
// (scripts/build-trending-snapshot.mjs KEEP_PER_MONTH). Wider than
// TRENDING_COUNT so warm-price pool / legacy live ranking still have headroom.
// Must stay ≤ /api/wind MAX_SPOT_IDS (50).
export const TRENDING_POOL_MAX = 40;

// Wind Value floor for live /api/trending ranking (not used by homepage
// climatology cards — those are pre-filtered at snapshot build time).
export const MIN_TRENDING_STARS = 4;

/** True while wind is loading (null) or live stars clear the Trending floor. */
export function passesTrendingWindFloor(score: number | null): boolean {
  return score == null || score >= MIN_TRENDING_STARS;
}

/** Homepage Trending knot floor — displayed (rounded) daytime mean. */
export function passesTrendingTodayKtsFloor(kts: number): boolean {
  return kts >= MIN_TRENDING_TODAY_KTS;
}

/** Map snapshot entries → homepage card props (skill/conditions from spots-db). */
export function trendingEntriesToCards(
  entries: TrendingEntry[],
): TrendingLiveCard[] {
  const spots = new Map(
    getSpotsByIds(entries.map((e) => e.headlineSpotId)).map((s) => [s.id, s]),
  );
  const out: TrendingLiveCard[] = [];
  for (const e of entries) {
    const spot = spots.get(e.headlineSpotId);
    if (!spot) continue;
    out.push({
      spotId: e.headlineSpotId,
      destinationId: e.destinationId,
      name: e.name,
      country: e.country,
      skillLevels: spot.skillLevels,
      conditions: spot.conditions,
      windValueStars: e.windValueStars,
      avgWindSpeedKts: e.meanWindKts,
      siblingNames: e.siblingNames,
      nearestAirport: e.nearestAirport,
      beginnerFriendly: spot.skillLevels.includes("beginner"),
      bestSeasonLabel: getBestSeasonLabel(spot),
    });
  }
  return out;
}

/**
 * Climatology candidate pool for `today`'s UTC month (worldwide, ≥4★ at
 * snapshot build). Homepage display ranking is live 10 kt in
 * loadHomepageTrendingCards(); this helper is the cold Open-Meteo fill set
 * and the warm-price pool — sync, no forecast I/O.
 */
export function getHomepageTrendingCards(
  today: Date = new Date(),
  limit: number = TRENDING_COUNT,
): TrendingLiveCard[] {
  return trendingEntriesToCards(trendingEntries(today).slice(0, limit));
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
// destinationId at build time). The warm cron pre-prices this whole pool.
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
