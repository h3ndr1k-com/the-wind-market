#!/usr/bin/env node
// scripts/audit_flight_coverage.mjs
// Audits Duffel/estimate coverage across every unique nearestAirport in
// spots-data.ts. Drives the running dev server's /api/flights/price so it
// reuses the same caching, rate limiter, and fallback logic the app uses.
//
// Output:
//   1. Live console table with per-airport status
//   2. .tmp/flight-coverage-audit.json with full results
//   3. Summary: % covered by Duffel, by estimate, CTA-only, by origin
//
// Usage (with dev server running on localhost:3000):
//   node scripts/audit_flight_coverage.mjs
//
// Knobs at the top: ORIGINS, DEPART, RETURN, RATE_LIMIT_MS.

import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO = path.resolve(__dirname, "..");

// --- Config ---
const ORIGINS = ["YUL", "AMS"]; // Hendrik's known origins
const DEPART = "2026-07-15";    // mid-summer to avoid blackout dates
const RETURN = "2026-07-29";
const CURRENCY = "EUR";
const BASE_URL = process.env.AUDIT_BASE ?? "http://localhost:3000";
const RATE_LIMIT_MS = 700;      // ~85 req/min, well under the 120/min server cap
const OUT_PATH = path.join(REPO, ".tmp", "flight-coverage-audit.json");

// --- Beta gate cookie ---
// Compute the expected gate cookie from GATE_PASSWORD/GATE_SECRET in .env.local
// so we can punch through the beta gate without redirecting. Matches the hash
// in middleware.ts: sha256(`${password}:${secret}`) hex.
function readEnv() {
  const envPath = path.join(REPO, ".env.local");
  if (!fs.existsSync(envPath)) return {};
  const out = {};
  for (const line of fs.readFileSync(envPath, "utf8").split("\n")) {
    const m = line.match(/^([A-Z_][A-Z0-9_]*)=(.*)$/);
    if (m) out[m[1]] = m[2].replace(/^["']|["']$/g, "");
  }
  return out;
}
const env = readEnv();
const COOKIE = (() => {
  const pw = env.GATE_PASSWORD;
  const secret = env.GATE_SECRET;
  if (!pw || !secret) return null;
  const h = crypto.createHash("sha256").update(`${pw}:${secret}`).digest("hex");
  return `wind_gate=${h}`;
})();
if (COOKIE) console.log("Gate cookie computed; will bypass beta gate.");

// --- Load spots data ---
function extractSpots() {
  const src = fs.readFileSync(path.join(REPO, "src/lib/spots-data.ts"), "utf8");
  // Pull triples of (id, name, country, nearestAirport) using a forgiving regex.
  // Each spot block has these fields, often interleaved with other fields, so
  // we capture them with non-greedy lookups.
  const blocks = src.split(/\n  {/); // crude block split on "  {"
  const spots = [];
  for (const block of blocks) {
    const id = block.match(/id:\s*"([^"]+)"/)?.[1];
    const name = block.match(/name:\s*"([^"]+)"/)?.[1];
    const country = block.match(/country:\s*"([^"]+)"/)?.[1];
    const airport = block.match(/nearestAirport:\s*"([A-Z]{3})"/)?.[1];
    if (id && airport && country) {
      spots.push({ id, name, country, airport });
    }
  }
  return spots;
}

const spots = extractSpots();
console.log(`Loaded ${spots.length} spots from spots-data.ts`);

const airportToSpots = new Map();
for (const s of spots) {
  if (!airportToSpots.has(s.airport)) airportToSpots.set(s.airport, []);
  airportToSpots.get(s.airport).push(s);
}
const uniqueAirports = [...airportToSpots.keys()].sort();
console.log(`${uniqueAirports.length} unique airports`);
console.log(`Total calls planned: ${uniqueAirports.length * ORIGINS.length}`);
console.log(`Estimated time: ~${Math.ceil((uniqueAirports.length * ORIGINS.length * RATE_LIMIT_MS) / 60000)} min`);
console.log("");

// --- Audit ---
async function probe(origin, dest) {
  const url = new URL("/api/flights/price", BASE_URL);
  url.searchParams.set("origin", origin);
  url.searchParams.set("destination", dest);
  url.searchParams.set("depart", DEPART);
  url.searchParams.set("return", RETURN);
  url.searchParams.set("currency", CURRENCY);
  try {
    const r = await fetch(url.toString(), {
      headers: COOKIE ? { Cookie: COOKIE } : {},
      redirect: "manual",
    });
    if (r.status === 307 || r.status === 302) {
      return { status: "gated", code: r.status };
    }
    const j = await r.json();
    if (!r.ok) return { status: "http_error", code: r.status };
    if (j.amount && j.isEstimate) {
      return { status: "estimate", amount: j.amount };
    }
    if (j.amount) {
      return { status: "duffel", amount: j.amount, carrier: j.carrier ?? null };
    }
    // amount null
    if (j.deepLinkUrl) return { status: "cta", reason: j.reason ?? null };
    return { status: "dead", reason: j.reason ?? null };
  } catch (err) {
    return { status: "fetch_error", msg: String(err).slice(0, 200) };
  }
}

const results = {};
let done = 0;
const total = uniqueAirports.length * ORIGINS.length;

for (const airport of uniqueAirports) {
  results[airport] = { spots: airportToSpots.get(airport).length, by_origin: {} };
  for (const origin of ORIGINS) {
    const r = await probe(origin, airport);
    results[airport].by_origin[origin] = r;
    done++;
    const status = r.status.padEnd(10);
    const detail = r.amount ? `€${r.amount}` : r.reason ?? r.msg ?? "";
    console.log(
      `[${String(done).padStart(4)}/${total}] ${origin}→${airport}  ${status}  ${detail}`
    );
    await new Promise((r) => setTimeout(r, RATE_LIMIT_MS));
  }
}

// --- Write JSON ---
fs.mkdirSync(path.dirname(OUT_PATH), { recursive: true });
fs.writeFileSync(OUT_PATH, JSON.stringify({ origins: ORIGINS, depart: DEPART, return: RETURN, results }, null, 2));
console.log(`\nWrote ${OUT_PATH}`);

// --- Summary ---
function summarize(origin) {
  const buckets = { duffel: 0, estimate: 0, cta: 0, dead: 0, error: 0 };
  let spotsCovered = 0, spotsLost = 0;
  for (const airport of uniqueAirports) {
    const r = results[airport].by_origin[origin];
    const s = r.status;
    if (s === "duffel") { buckets.duffel++; spotsCovered += results[airport].spots; }
    else if (s === "estimate") { buckets.estimate++; spotsCovered += results[airport].spots; }
    else if (s === "cta") { buckets.cta++; spotsLost += results[airport].spots; }
    else if (s === "dead") { buckets.dead++; spotsLost += results[airport].spots; }
    else { buckets.error++; }
  }
  return { buckets, spotsCovered, spotsLost };
}

console.log("\n=== Coverage Summary ===");
for (const origin of ORIGINS) {
  const s = summarize(origin);
  const tot = uniqueAirports.length;
  const pct = (n) => `${((n / tot) * 100).toFixed(1)}%`;
  console.log(`\nFrom ${origin}:`);
  console.log(`  Duffel live:    ${String(s.buckets.duffel).padStart(3)} airports (${pct(s.buckets.duffel)})`);
  console.log(`  Estimate:       ${String(s.buckets.estimate).padStart(3)} airports (${pct(s.buckets.estimate)})`);
  console.log(`  CTA-only:       ${String(s.buckets.cta).padStart(3)} airports (${pct(s.buckets.cta)})`);
  console.log(`  Dead (no link): ${String(s.buckets.dead).padStart(3)} airports (${pct(s.buckets.dead)})`);
  console.log(`  Errors:         ${String(s.buckets.error).padStart(3)} airports`);
  console.log(`  Spots covered:  ${s.spotsCovered}/${spots.length} (${((s.spotsCovered / spots.length) * 100).toFixed(1)}%)`);
}

// --- Top failing airports (by spot impact) ---
console.log("\n=== Top 20 failing airports by spot impact (CTA/dead from BOTH origins) ===");
const failures = [];
for (const airport of uniqueAirports) {
  const r = results[airport].by_origin;
  const allFail = ORIGINS.every((o) => ["cta", "dead", "error"].includes(r[o]?.status));
  if (allFail) {
    failures.push({
      airport,
      spots: results[airport].spots,
      countries: [...new Set(airportToSpots.get(airport).map((s) => s.country))].join(", "),
      sample: airportToSpots.get(airport)[0].name,
    });
  }
}
failures.sort((a, b) => b.spots - a.spots);
for (const f of failures.slice(0, 20)) {
  console.log(`  ${f.airport}  ${String(f.spots).padStart(2)} spots  ${f.countries.padEnd(28)} (e.g. ${f.sample})`);
}
console.log(`\nTotal airports failing from BOTH origins: ${failures.length} (${((failures.length / uniqueAirports.length) * 100).toFixed(1)}%)`);
const lostSpotsBoth = failures.reduce((s, f) => s + f.spots, 0);
console.log(`Total spots lost (no live price from either origin): ${lostSpotsBoth}/${spots.length} (${((lostSpotsBoth / spots.length) * 100).toFixed(1)}%)`);
