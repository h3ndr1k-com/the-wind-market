// Generates src/lib/trending-snapshot.json: a weekly-precomputed snapshot of
// the world's top spots by wind for each calendar month, so the homepage
// "Trending Spots" row can be SSR-rendered into the initial HTML instead of
// waiting on a client-side live-wind fetch.
//
// Run via:  npx tsx scripts/build-trending-snapshot.mjs   (or npm run build:trending)
//
// The snapshot stars are computed with the EXACT climatology branch the spot
// detail page uses (spot-detail.tsx ~L438) so a spot reads the same rating on
// the home row and on its own page — consistency is load-bearing.
//
// This runs at build time in Node, so Date.now()/new Date() are fine here.

import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";

import { KITE_SPOTS } from "../src/lib/spots-data.ts";
import { filterRecommendableSpots } from "../src/lib/paused-countries.ts";
import {
  rankSpotsByClimatology,
  calculateWindValueScore,
  isClimatologyKiteable,
} from "../src/lib/scoring.ts";

// Cards render skill badges; ~29 catalog entries still have skillLevels: []
// (incomplete imports), so keep them out of the homepage pool.
const FLY_TO_SPOTS = filterRecommendableSpots(KITE_SPOTS).filter(
  (s) => s.skillLevels.length > 0,
);

const __dirname = dirname(fileURLToPath(import.meta.url));
const OUT = resolve(__dirname, "../src/lib/trending-snapshot.json");

const VERSION = 1;

// Pool membership floor (climatology stars). The pool is a candidate list
// (poll priority, warm-price keys, dev fixture); the live row culls calm cards
// after the 14-day forecast hydrates, so no star floor here: rank in-season
// spots by climatology stars and keep the top 40.
//
// History: this was 4.0 while ~340 spots stored ERA5 mean knots in
// kiteableHoursByMonth. That bug read every knots spot as ~100% rideable at
// ~19 kt, so stars clustered at 4.4. With real/estimated hours, ERA5's
// smoothed coastal wind puts most spots below 4★ and a 4.0 floor left 3-13
// cards per month. Cap at 40 so the homepage wind summary stays under
// /api/wind MAX_SPOT_IDS (50).
const MIN_SNAPSHOT_STARS = 0;
// Keep in sync with TRENDING_POOL_MAX in src/lib/trending-window.ts.
const KEEP_PER_MONTH = 40;

// Representative monthly mean wind for a spot. Logged mean where present
// (~77/416 spots), else inferred from kiteable-hours/day. This mirrors
// estimatedMeanKts() in spot-detail.tsx so the seeded card's kts and stars
// match what the detail page would synthesize for the same month.
function meanKtsFor(spot, monthIdx) {
  const m = spot.meanWindKtsByMonth?.[monthIdx];
  if (m != null && Number.isFinite(m)) return m;
  const k = spot.kiteableHoursByMonth?.[monthIdx];
  if (k != null && Number.isFinite(k)) {
    return Math.round(10 + Math.min(11, Math.max(0, k)) * 0.9);
  }
  return null;
}

// EXACT climatology star formula from spot-detail.tsx (~L438-445): the month's
// kiteable hours/day → ride %, mean wind → strength, fed through the same
// calculateWindValueScore the whole app speaks in. No flight cost in the
// snapshot (pure wind), so the star is pure wind quality.
function climatologyStars(spot, monthIdx) {
  const hoursPerDay = spot.kiteableHoursByMonth?.[monthIdx];
  if (hoursPerDay == null || !Number.isFinite(hoursPerDay)) return null;
  const climRidePct = Math.min(100, (hoursPerDay / 10) * 100);
  const avgWindKts = meanKtsFor(spot, monthIdx);
  if (avgWindKts == null) return null;
  const { stars } = calculateWindValueScore({
    avgWindKts,
    rideableHoursPct: climRidePct,
    kiteableDaysPct: climRidePct,
  });
  return { stars, hoursPerDay, meanWindKts: avgWindKts };
}

function buildMonth(month) {
  const monthIdx = month - 1;
  // Same climatology ranking the homepage uses for its candidate pool.
  const ranked = rankSpotsByClimatology(FLY_TO_SPOTS, month, "kite");

  // Collapse by destinationId (one headline spot + sibling names) — the SAME
  // grouping trending-spots.tsx does. The best-scoring spot is the headline;
  // the rest of the cluster ride along as siblingNames.
  const byDest = new Map();
  const out = [];
  const countryCount = new Map();
  for (const spot of ranked) {
    if (!isClimatologyKiteable(spot, monthIdx)) continue;

    const scored = climatologyStars(spot, monthIdx);
    if (!scored) continue;
    if (scored.stars < MIN_SNAPSHOT_STARS) continue;

    const key = spot.destinationId ?? spot.id;
    const at = byDest.get(key);
    if (at === undefined) {
      const country = spot.country || "Unknown";
      const n = countryCount.get(country) ?? 0;
      if (n >= 1) continue;
      countryCount.set(country, n + 1);
      byDest.set(key, out.length);
      out.push({
        destinationId: key,
        headlineSpotId: spot.id,
        name: spot.name,
        country: spot.country,
        nearestAirport: spot.nearestAirport,
        siblingNames: [],
        windValueStars: Math.round(scored.stars * 10) / 10,
        kiteableHoursPerDay: Math.round(scored.hoursPerDay * 100) / 100,
        meanWindKts: Math.round(scored.meanWindKts * 10) / 10,
      });
    } else {
      out[at].siblingNames.push(spot.name);
    }
  }

  // Fill remaining slots with a 2nd destination per country if the world list is thin.
  if (out.length < KEEP_PER_MONTH) {
    for (const spot of ranked) {
      if (out.length >= KEEP_PER_MONTH) break;
      if (!isClimatologyKiteable(spot, monthIdx)) continue;
      const scored = climatologyStars(spot, monthIdx);
      if (!scored || scored.stars < MIN_SNAPSHOT_STARS) continue;
      const key = spot.destinationId ?? spot.id;
      if (byDest.has(key)) continue;
      byDest.set(key, out.length);
      out.push({
        destinationId: key,
        headlineSpotId: spot.id,
        name: spot.name,
        country: spot.country,
        nearestAirport: spot.nearestAirport,
        siblingNames: [],
        windValueStars: Math.round(scored.stars * 10) / 10,
        kiteableHoursPerDay: Math.round(scored.hoursPerDay * 100) / 100,
        meanWindKts: Math.round(scored.meanWindKts * 10) / 10,
      });
    }
  }

  // rankSpotsByClimatology already sorts the pool by hours/day, but collapsing
  // can reorder slightly — sort the headline cards by stars descending so the
  // row reads best-first, matching the trending row's sort.
  out.sort((a, b) => b.windValueStars - a.windValueStars);
  const DISPLAY = 10;
  const head = [];
  const rest = [];
  const usedCountry = new Set();
  for (const e of out) {
    if (head.length < DISPLAY && !usedCountry.has(e.country)) {
      usedCountry.add(e.country);
      head.push(e);
    } else {
      rest.push(e);
    }
  }
  return [...head, ...rest].slice(0, KEEP_PER_MONTH);
}

const byMonth = {};
for (let m = 1; m <= 12; m++) {
  byMonth[String(m)] = buildMonth(m);
}

const snapshot = {
  generatedAt: new Date().toISOString(),
  version: VERSION,
  byMonth,
};

writeFileSync(OUT, JSON.stringify(snapshot, null, 2) + "\n");

const counts = Object.entries(byMonth)
  .map(([m, e]) => `${m}:${e.length}`)
  .join(" ");
console.log(`[build-trending-snapshot] wrote ${OUT}`);
console.log(`[build-trending-snapshot] entries per month → ${counts}`);
