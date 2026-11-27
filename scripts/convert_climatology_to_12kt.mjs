#!/usr/bin/env node
/**
 * One-shot (2026-11): convert src/lib/spots-data.ts `kiteableHoursByMonth`
 * from hours/day ≥ 15 kt to hours/day ≥ 12 kt, the product's riding
 * threshold (the live forecast already counts 12 kt).
 *
 * Uses hours15To12 (Weibull fit per spot-month, src/lib/kts-to-hours.ts) and
 * flags every converted spot `climatologyEstimated: true`. The daily
 * climatology refresh (scripts/refresh_climatology_from_ts.py, now 12 kt)
 * replaces these estimates with measured hours spot by spot.
 *
 * Idempotency: spots that already carry `climatologyThresholdKts: 12` are
 * left alone; every converted spot gets that marker.
 *
 * Usage (repo root):
 *   npx tsx scripts/convert_climatology_to_12kt.mjs        # rewrite in place
 *   npx tsx scripts/convert_climatology_to_12kt.mjs --dry  # report only
 */
import { readFileSync, writeFileSync } from "node:fs";
import { hours15To12 } from "../src/lib/kts-to-hours.ts";

const TS_PATH = "src/lib/spots-data.ts";
const dry = process.argv.includes("--dry");
const KITE_RE = /( *)kiteableHoursByMonth: (\[[^\]]*\]),\n/;
const MEAN_RE = /meanWindKtsByMonth: (\[[^\]]*\]),/;

let converted = 0;
let skipped = 0;
const src = readFileSync(TS_PATH, "utf8");
const out = src.replace(/\{\n(?: {4}\/\/[^\n]*\n)* {4}id: "([^"]+)"[\s\S]*?\n {0,2}\},\n/g, (block, id) => {
  const m = block.match(KITE_RE);
  if (!m) return block;
  if (block.includes("climatologyThresholdKts: 12")) {
    skipped++;
    return block;
  }
  const lat = Number((block.match(/\n\s*lat: (-?[\d.]+),/) || [])[1]);
  if (!Number.isFinite(lat)) throw new Error(`No lat for ${id}`);
  const hours15 = JSON.parse(m[2]);
  const meanMatch = block.match(MEAN_RE);
  const means = meanMatch ? JSON.parse(meanMatch[1]) : null;
  const hours12 = hours15.map((h, i) => hours15To12(h, means?.[i], lat, i));
  const indent = m[1];
  let tail = `${indent}climatologyThresholdKts: 12,\n`;
  if (!block.includes("climatologyEstimated:")) tail += `${indent}climatologyEstimated: true,\n`;
  converted++;
  let next = block.replace(
    KITE_RE,
    `${indent}kiteableHoursByMonth: ${JSON.stringify(hours12).replace(/,/g, ", ")},\n${tail}`,
  );
  next = next.replace("climatologyEstimated: false", "climatologyEstimated: true");
  return next;
});

console.log(`converted ${converted} spots to ≥ 12 kt; already 12 kt: ${skipped}`);
if (!dry && converted > 0) {
  writeFileSync(TS_PATH, out);
  console.log(`wrote ${TS_PATH}`);
}
