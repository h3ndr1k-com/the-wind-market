#!/usr/bin/env node
/**
 * One-shot repair for legacy climatology in src/lib/spots-data.ts.
 *
 * Bug: scripts/build_spots_data.py wrote ERA5 *mean daytime knots*
 * (data/kitespots/spot-climatology.json → meanKtsByMonth) into
 * `kiteableHoursByMonth`, which every consumer reads as *hours/day ≥ 15 kt*.
 * The plausibility gate (isPlausibleKiteableHours, cap 9.5 h/day) then
 * rejected the windiest months as "corrupt" — e.g. every Central America
 * spot in January — so fixed-date searches beyond the 14-day forecast
 * horizon showed "No wind data available".
 *
 * A spot's array is classified as KNOTS when the spot has no
 * `meanWindKtsByMonth` AND either:
 *   - the array is byte-identical to a meanKtsByMonth entry in
 *     data/kitespots/spot-climatology.json, or
 *   - any month exceeds 10 (impossible as hours: the hours pipeline samples
 *     a 10-hour window, 9–18 local).
 * Spots that already carry meanWindKtsByMonth but have impossible hours
 * (> 10) get their hours re-estimated from those means the same way.
 * Everything else is left untouched (some legacy arrays really are hours,
 * e.g. the Dutch lake spots at 0.6–3 h/day).
 *
 * For knots arrays:
 *   - meanWindKtsByMonth := original values
 *   - kiteableHoursByMonth := estimated hours/day ≥ 15 kt from the empirical
 *     KTS_TO_HOURS_CURVE below (median measured hours per knot bin over the
 *     spots with real 10-yr ERA5 hours).
 *     Clamped to 90% of min(daylight, 10 h).
 *   - climatologyEstimated: true  (scripts/refresh_climatology_from_ts.py
 *     removes the flag when it writes measured hours)
 *
 * Usage (from repo root):
 *   npx tsx scripts/fix_legacy_knots_climatology.mjs          # rewrite in place
 *   npx tsx scripts/fix_legacy_knots_climatology.mjs --dry    # report only
 *   npx tsx scripts/fix_legacy_knots_climatology.mjs --recalibrate  # re-estimate flagged spots
 */
import { readFileSync, writeFileSync } from "node:fs";
import { estimateKiteableHours } from "../src/lib/kts-to-hours.ts"; // ≥ 12 kt hours

const TS_PATH = "src/lib/spots-data.ts";
const CLIM_PATH = "data/kitespots/spot-climatology.json";
const WINDOW_HOURS = 10;
const dry = process.argv.includes("--dry");
// --recalibrate: re-estimate hours for every spot already flagged
// climatologyEstimated (after a curve change).
const recalibrate = process.argv.includes("--recalibrate");

const clim = JSON.parse(readFileSync(CLIM_PATH, "utf8"));
const knotSignatures = new Set(
  Object.values(clim)
    .filter((e) => Array.isArray(e?.meanKtsByMonth))
    .map((e) => JSON.stringify(e.meanKtsByMonth)),
);

const src = readFileSync(TS_PATH, "utf8");
const KITE_RE = /( *)kiteableHoursByMonth: (\[[^\]]*\]),\n/;
let fixed = 0;
let skippedHours = 0;
const fixedIds = [];

// Spot objects start with "{\n    id:" at column 0 in the generated file.
const MEAN_RE = /( *)meanWindKtsByMonth: (\[[^\]]*\]),\n/;

const out = src.replace(/\{\n    id: "([^"]+)"[\s\S]*?\n {0,2}\},\n/g, (block, id) => {
  const m = block.match(KITE_RE);
  if (!m) return block;
  const values = JSON.parse(m[2]);
  const meanMatch = block.match(MEAN_RE);
  if (meanMatch && recalibrate && block.includes("climatologyEstimated: true")) {
    const lat = Number((block.match(/\n\s*lat: (-?[\d.]+),/) || [])[1]);
    const hours = JSON.parse(meanMatch[2]).map((kts, i) => estimateKiteableHours(kts, lat, i));
    fixed++;
    fixedIds.push(id);
    return block.replace(KITE_RE, `${m[1]}kiteableHoursByMonth: ${JSON.stringify(hours).replace(/,/g, ", ")},\n`);
  }
  if (meanMatch) {
    // Spot already has measured mean knots. Its hours are only rewritten when
    // impossible (> the 10 h window), e.g. Kalpitiya's 13.7 h/day.
    if (!values.some((v) => v > WINDOW_HOURS)) return block;
    const lat = Number((block.match(/\n\s*lat: (-?[\d.]+),/) || [])[1]);
    const means = JSON.parse(meanMatch[2]);
    const hours = means.map((kts, i) => estimateKiteableHours(kts, lat, i));
    fixed++;
    fixedIds.push(id);
    const flag = block.includes("climatologyEstimated:") ? "" : `${m[1]}climatologyEstimated: true,\n`;
    return block.replace(
      KITE_RE,
      `${m[1]}kiteableHoursByMonth: ${JSON.stringify(hours).replace(/,/g, ", ")},\n${flag}`,
    );
  }
  const isKnots =
    knotSignatures.has(JSON.stringify(values)) || values.some((v) => v > WINDOW_HOURS);
  if (!isKnots) {
    skippedHours++;
    return block;
  }
  const lat = Number((block.match(/\n\s*lat: (-?[\d.]+),/) || [])[1]);
  if (!Number.isFinite(lat)) throw new Error(`No lat for ${id}`);
  const hours = values.map((kts, i) => estimateKiteableHours(kts, lat, i));
  const indent = m[1];
  fixed++;
  fixedIds.push(id);
  return block.replace(
    KITE_RE,
    `${indent}meanWindKtsByMonth: ${JSON.stringify(values).replace(/,/g, ", ")},\n` +
      `${indent}kiteableHoursByMonth: ${JSON.stringify(hours).replace(/,/g, ", ")},\n` +
      `${indent}climatologyEstimated: true,\n`,
  );
});

console.log(`knots→hours fixed: ${fixed}; legacy hours left as-is: ${skippedHours}`);
if (dry) {
  console.log(fixedIds.join(" "));
} else if (fixed > 0) {
  writeFileSync(TS_PATH, out);
  console.log(`wrote ${TS_PATH}`);
}
