// Warms the L2 (Supabase) wind-forecast cache for every spot by fetching
// Open-Meteo DIRECTLY from the machine running this script and writing
// through wind-api's normal L2 path (service-role key).
//
// Run via:  npx tsx scripts/warm-wind.mjs
// Env:      NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY
//
// Why not the /api/cron/warm-wind endpoint? Open-Meteo heavily throttles
// Vercel's shared egress IPs under sustained fan-out — a full warm from a
// Vercel function wrote zero rows in 5 minutes (2026-07-03), while the same
// code from a residential/CI IP finishes 416 spots in ~35s. GitHub Actions
// runs this from the runner's own IP instead.

import { KITE_SPOTS } from "../src/lib/spots-data.ts";
import { fetchAllWindForecasts } from "../src/lib/wind-api.ts";

const startedAt = Date.now();
const results = await fetchAllWindForecasts(KITE_SPOTS);

let succeeded = 0;
for (const spot of KITE_SPOTS) {
  if ((results.get(spot.id)?.length ?? 0) > 0) succeeded += 1;
}
const failed = KITE_SPOTS.length - succeeded;

console.log(
  JSON.stringify({
    attempted: KITE_SPOTS.length,
    succeeded,
    failed,
    durationMs: Date.now() - startedAt,
  }),
);

// Tolerate a few stragglers (out-of-grid points, transient upstream blips);
// fail the run only when warming substantially didn't happen.
if (succeeded < KITE_SPOTS.length * 0.9) {
  console.error(`warm-wind: only ${succeeded}/${KITE_SPOTS.length} spots warmed`);
  process.exit(1);
}
