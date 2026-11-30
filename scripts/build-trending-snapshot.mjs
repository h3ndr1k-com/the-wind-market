// Generates src/lib/trending-snapshot.json: a weekly-precomputed snapshot of
// the world's top spots by wind for each calendar month, so the homepage
// "Trending Spots" row can be SSR-rendered into the initial HTML instead of
// waiting on a client-side live-wind fetch.
//
// Run via:  npx tsx scripts/build-trending-snapshot.mjs   (or npm run build:trending)
//
// The snapshot stars come from climatologyWindValueScore() in scoring.ts —
// the same function the spot detail page's beyond-forecast rating calls — so a
// spot reads the same rating on the home row and on its own page.
//
// This runs at build time in Node, so Date.now()/new Date() are fine here.

import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";

import { KITE_SPOTS } from "../src/lib/spots-data.ts";
import { filterRecommendableSpots } from "../src/lib/paused-countries.ts";
import {
  rankSpotsByClimatology,
  climatologyWindValueScore,
  isClimatologyKiteable,
} from "../src/lib/scoring.ts";

const FLY_TO_SPOTS = filterRecommendableSpots(KITE_SPOTS);

const __dirname = dirname(fileURLToPath(import.meta.url));
const OUT = resolve(__dirname, "../src/lib/trending-snapshot.json");

const VERSION = 1;

// Pool membership floor (climatology stars). Distinct from the live display
// floor MIN_TRENDING_STARS = 4 in trending-window.ts. With honest climatology
// (real hours/day ≥ 15 kt, not mean knots read as hours) only ~5–20
// destinations per month clear 4★ — shoulder months (Apr, Sep) have ~5 — so a
// 4★ floor cannot fill TRENDING_COUNT (16). 3★ matches
// TRENDING_BACKFILL_MIN_STARS: the pool is a candidate list for the warm-price
// cron and cold fill, cards keep their own honest stars, and the row is sorted
// best-first so 4★+ spots still lead. Cap at 40 so the homepage wind summary
// stays under /api/wind MAX_SPOT_IDS (50).
const MIN_SNAPSHOT_STARS = 3.0;
// Keep in sync with TRENDING_POOL_MAX in src/lib/trending-window.ts.
const KEEP_PER_MONTH = 40;

function climatologyStars(spot, monthIdx) {
  const score = climatologyWindValueScore(spot, monthIdx);
  if (!score) return null;
  return {
    stars: score.stars,
    hoursPerDay: score.hoursPerDay,
    meanWindKts: score.meanWindKts,
  };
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
