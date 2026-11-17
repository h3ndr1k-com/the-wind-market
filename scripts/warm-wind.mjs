// Warms the L2 (Supabase) wind-forecast cache for every spot by fetching
// Open-Meteo DIRECTLY from the machine running this script and writing
// through wind-api's normal L2 path (service-role key).
//
// Run via:  npx tsx scripts/warm-wind.mjs
// Env:      NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY
//
// Success is measured against the DATABASE (rows with a future expires_at),
// never against fetchAllWindForecasts' return value — the stale-L2 fallback
// inside it fills failed spots with old data, which made a run where
// Open-Meteo was fully down (2026-07-03 incident) report 416/416 "warmed"
// while writing zero rows. The DB count can't be fooled.
//
// Why not the /api/cron/warm-wind endpoint? Vercel Hobby caps crons at
// 2/day, and Vercel egress is the worst-served IP pool for Open-Meteo.
// Runner + retry passes + fresh-skip converge across scheduled runs; the
// 48h stale fallback in wind-api covers upstream incidents.

import { createClient } from "@supabase/supabase-js";
import { KITE_SPOTS } from "../src/lib/spots-data.ts";
import { fetchAllWindForecasts } from "../src/lib/wind-api.ts";

const RETRY_PASSES = 2;
const RETRY_COOLDOWN_MS = 90_000;

const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL,
  process.env.SUPABASE_SERVICE_ROLE_KEY,
);

async function freshSpotIds() {
  const { data, error } = await supabase
    .from("wind_forecast_cache")
    .select("spot_id")
    .gt("expires_at", new Date().toISOString());
  if (error) throw new Error(`fresh-count query failed: ${error.message}`);
  return new Set((data ?? []).map((r) => r.spot_id));
}

const startedAt = Date.now();
let fresh = await freshSpotIds();
let refreshedAny = false;

for (let pass = 0; pass <= RETRY_PASSES; pass++) {
  const remaining = KITE_SPOTS.filter((s) => !fresh.has(s.id));
  if (remaining.length === 0) break;
  if (pass > 0) {
    console.log(`pass ${pass}: ${remaining.length} spots still cold, cooling down ${RETRY_COOLDOWN_MS / 1000}s…`);
    await new Promise((r) => setTimeout(r, RETRY_COOLDOWN_MS));
  }
  await fetchAllWindForecasts(remaining);
  const previous = fresh;
  fresh = await freshSpotIds();
  if ([...fresh].some((id) => !previous.has(id))) refreshedAny = true;
}

const succeeded = KITE_SPOTS.filter((s) => fresh.has(s.id)).length;
console.log(
  JSON.stringify({
    attempted: KITE_SPOTS.length,
    freshInDb: succeeded,
    failed: KITE_SPOTS.length - succeeded,
    durationMs: Date.now() - startedAt,
  }),
);

// Precompute trending card lists into one small wind_forecast_cache row so
// `/` and `/api/trending` never scan every forecast on render. Skipped when
// this run refreshed nothing — the rebuild reads every spot's forecast and was
// the most expensive query in the database (Disk IO budget, 2026-11).
if (!refreshedAny) {
  console.log(JSON.stringify({ trending: "skipped_no_changes" }));
} else {
  try {
    const { computeAndStoreTrendingWarm } = await import(
      "../src/lib/trending-warm-compute.ts"
    );
    const trending = await computeAndStoreTrendingWarm();
    console.log(JSON.stringify({ trending }));
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.warn(`warm-wind: trending compute failed: ${msg}`);
  }
}

// Tolerate stragglers (out-of-grid points, transient blips); fail the run
// when warming substantially didn't happen — e.g. an upstream outage. The
// 2h schedule keeps retrying; the stale fallback keeps the site serving.
if (succeeded < KITE_SPOTS.length * 0.9) {
  console.error(`warm-wind: only ${succeeded}/${KITE_SPOTS.length} spots fresh in DB`);
  process.exit(1);
}
