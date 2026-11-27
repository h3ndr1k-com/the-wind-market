// Warms the L2 (Supabase) wind-forecast cache by fetching Open-Meteo
// DIRECTLY from the machine running this script and writing rows with the
// service-role key.
//
// Run via:  npx tsx scripts/warm-wind.mjs
// Env:      NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY
//           OPEN_METEO_RPM (optional, default 300 requests/min)
//           WARM_WIND_BUDGET_SEC (optional, default 360)
//
// How a run works (src/lib/wind-warm.ts):
//   1. Plan from metadata only (spot_id, fetched_at, expires_at): missing
//      rows first, then expired stalest-first; fresh rows are skipped.
//   2. Fetch paced under Open-Meteo's free per-minute limit. A per-minute 429
//      pauses briefly; an hourly/daily 429 stops the run. Whatever wasn't
//      reached is first in line next run, so consecutive runs converge.
//   3. Write in small sequential upserts with a real abort timeout.
// It never reads forecast payloads in bulk: a 675-row full-payload read timed
// out, tripped the instance-wide DB backoff, and silently dropped every write
// that followed (2026-11 incident; also made the trending write see nothing).
//
// Success is measured against the DATABASE (a re-plan after the run), never
// against fetch results alone (2026-07-03: a run "warmed" 416/416 spots
// while writing zero rows).
//
// Exit code: 1 only for real breakage (DB unreadable, most writes rejected,
// or nothing written while the servable cache is thin). A run cut short by
// Open-Meteo's quota is normal on shared runner IPs: exit 0 with a warning.

import { appendFileSync } from "node:fs";
import { KITE_SPOTS } from "../src/lib/spots-data.ts";
import { planWarm, runWindWarm } from "../src/lib/wind-warm.ts";
import { clearWindCacheBackoff } from "../src/lib/wind-cache.ts";

const budgetSec = Number(process.env.WARM_WIND_BUDGET_SEC) || 360;
const rpm = Number(process.env.OPEN_METEO_RPM) || undefined;
/** Below this share of servable spots, a run that wrote nothing is a failure. */
const MIN_SERVABLE_SHARE = 0.8;

function summary(lines) {
  const file = process.env.GITHUB_STEP_SUMMARY;
  if (!file) return;
  try {
    appendFileSync(file, `${lines.join("\n")}\n`);
  } catch {
    // summary is best-effort
  }
}

function fail(message) {
  console.error(`::error::warm-wind: ${message}`);
  summary([`**warm-wind failed:** ${message}`]);
  process.exit(1);
}

const startedAt = Date.now();

let before;
try {
  before = await planWarm(KITE_SPOTS);
} catch (err) {
  fail(err instanceof Error ? err.message : String(err));
}
console.log(
  JSON.stringify({ phase: "plan", total: before.total, fresh: before.fresh, servable: before.servable, planned: before.plan.length }),
);

const run =
  before.plan.length > 0
    ? await runWindWarm(before.plan, {
        deadlineAt: startedAt + budgetSec * 1000,
        requestsPerMinute: rpm,
      })
    : null;
if (run) console.log(JSON.stringify({ phase: "warm", ...run }));

// Rebuild the homepage trending bundle from whatever L2 holds (fresh + up to
// 48h stale) whenever this run changed something. Clear any render-path
// backoff first so an earlier blip can't make the rank read come back empty.
let trending = null;
if (run && run.written > 0) {
  clearWindCacheBackoff();
  try {
    const { computeAndStoreTrendingWarm } = await import(
      "../src/lib/trending-warm-compute.ts"
    );
    trending = await computeAndStoreTrendingWarm();
    console.log(JSON.stringify({ phase: "trending", ...trending }));
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.warn(`::warning::warm-wind: trending compute failed: ${msg}`);
  }
} else {
  console.log(JSON.stringify({ phase: "trending", skipped: "no_changes" }));
}

let after;
try {
  after = await planWarm(KITE_SPOTS);
} catch (err) {
  fail(`post-run count failed: ${err instanceof Error ? err.message : String(err)}`);
}

const result = {
  total: after.total,
  freshBefore: before.fresh,
  freshInDb: after.fresh,
  servableInDb: after.servable,
  stillCold: after.plan.length,
  written: run?.written ?? 0,
  writeFailed: run?.writeFailed ?? 0,
  fetchFailed: run?.fetchFailed ?? 0,
  rateLimited: run?.rateLimited ?? {},
  stoppedReason: run?.stoppedReason ?? "nothing_to_do",
  trendingWrote: trending?.wrote ?? null,
  durationMs: Date.now() - startedAt,
};
console.log(JSON.stringify(result));
summary([
  "### warm-wind",
  "",
  "| fresh before | fresh after | servable (≤48h) | written | fetch failed | write failed | stop | trending |",
  "|---|---|---|---|---|---|---|---|",
  `| ${before.fresh}/${after.total} | ${after.fresh}/${after.total} | ${after.servable}/${after.total} | ${result.written} | ${result.fetchFailed} | ${result.writeFailed} | ${result.stoppedReason} | ${result.trendingWrote ?? "skipped"} |`,
]);

const writeAttempts = result.written + result.writeFailed;
if (writeAttempts > 0 && result.writeFailed / writeAttempts > 0.5) {
  fail(`${result.writeFailed}/${writeAttempts} row writes rejected by Supabase`);
}
if (run && result.written === 0 && after.servable < after.total * MIN_SERVABLE_SHARE) {
  fail(
    `wrote 0 rows and only ${after.servable}/${after.total} spots are servable (stop=${result.stoppedReason})`,
  );
}
if (after.plan.length > 0) {
  console.log(
    `::warning::warm-wind: partial run, ${after.fresh}/${after.total} fresh (stop=${result.stoppedReason}); the next run continues with the stalest spots`,
  );
}
if (trending && !trending.wrote) {
  console.log("::warning::warm-wind: trending bundle not written");
}
