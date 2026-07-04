// Warms the L2 (Supabase) wind-forecast cache for every spot by fetching
// Open-Meteo DIRECTLY from the machine running this script and writing
// through wind-api's normal L2 path (service-role key).
//
// Run via:  npx tsx scripts/warm-wind.mjs
// Env:      NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY
//
// Why not the /api/cron/warm-wind endpoint? Open-Meteo throttles by IP under
// sustained fan-out, and Vercel's shared egress is effectively always in that
// state (a full warm from a Vercel function wrote zero rows in 5 minutes,
// 2026-07-03). Runner IPs get throttled too on a bad day — hence the paced
// retry passes below plus the fresh-skip: every completed spot is skipped on
// the next pass AND the next scheduled run, so warming converges even when a
// single pass can't finish. L2 TTL is 3h with a 24h stale fallback, so a
// couple of failed runs never surface to users.

import { KITE_SPOTS } from "../src/lib/spots-data.ts";
import { fetchAllWindForecasts } from "../src/lib/wind-api.ts";

const RETRY_PASSES = 2;
const RETRY_COOLDOWN_MS = 90_000;

function unwarmed(results) {
  return KITE_SPOTS.filter((s) => (results.get(s.id)?.length ?? 0) === 0);
}

const startedAt = Date.now();
const results = await fetchAllWindForecasts(KITE_SPOTS);

let remaining = unwarmed(results);
for (let pass = 1; pass <= RETRY_PASSES && remaining.length > 0; pass++) {
  console.log(`pass ${pass}: ${remaining.length} spots still cold, cooling down ${RETRY_COOLDOWN_MS / 1000}s…`);
  await new Promise((r) => setTimeout(r, RETRY_COOLDOWN_MS));
  const retry = await fetchAllWindForecasts(remaining);
  for (const [id, hourly] of retry) {
    if (hourly.length > 0) results.set(id, hourly);
  }
  remaining = unwarmed(results);
}

const succeeded = KITE_SPOTS.length - remaining.length;
console.log(
  JSON.stringify({
    attempted: KITE_SPOTS.length,
    succeeded,
    failed: remaining.length,
    durationMs: Date.now() - startedAt,
  }),
);

// Tolerate stragglers (out-of-grid points, transient upstream blips); fail
// the run only when warming substantially didn't happen.
if (succeeded < KITE_SPOTS.length * 0.9) {
  console.error(`warm-wind: only ${succeeded}/${KITE_SPOTS.length} spots warmed`);
  process.exit(1);
}
