#!/usr/bin/env node
// Retries any (origin, destination) probes from the previous audit that
// errored out (http_error / fetch_error / gated). Reads .tmp/flight-coverage-audit.json,
// re-probes the failing pairs at a more conservative rate (1.5s gap),
// merges results back into the JSON, then prints a fresh summary.

import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO = path.resolve(__dirname, "..");
const IN_PATH = path.join(REPO, ".tmp", "flight-coverage-audit.json");
const BASE_URL = process.env.AUDIT_BASE ?? "http://localhost:3000";
const RATE_LIMIT_MS = 1500;

const data = JSON.parse(fs.readFileSync(IN_PATH, "utf8"));
const { origins, depart, return: returnDate, results } = data;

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
  const pw = env.GATE_PASSWORD, secret = env.GATE_SECRET;
  if (!pw || !secret) return null;
  return `wind_gate=${crypto.createHash("sha256").update(`${pw}:${secret}`).digest("hex")}`;
})();

const ERROR_STATUSES = new Set(["http_error", "fetch_error", "gated"]);
const retryQueue = [];
for (const [airport, entry] of Object.entries(results)) {
  for (const origin of origins) {
    const r = entry.by_origin[origin];
    if (r && ERROR_STATUSES.has(r.status)) {
      retryQueue.push({ origin, airport });
    }
  }
}
console.log(`Retrying ${retryQueue.length} errored probes...`);

async function probe(origin, dest) {
  const url = new URL("/api/flights/price", BASE_URL);
  url.searchParams.set("origin", origin);
  url.searchParams.set("destination", dest);
  url.searchParams.set("depart", depart);
  url.searchParams.set("return", returnDate);
  url.searchParams.set("currency", "EUR");
  try {
    const r = await fetch(url.toString(), {
      headers: COOKIE ? { Cookie: COOKIE } : {},
      redirect: "manual",
    });
    if (r.status === 307 || r.status === 302) return { status: "gated", code: r.status };
    if (!r.ok) return { status: "http_error", code: r.status };
    const j = await r.json();
    if (j.amount && j.isEstimate) return { status: "estimate", amount: j.amount };
    if (j.amount) return { status: "duffel", amount: j.amount, carrier: j.carrier ?? null };
    if (j.deepLinkUrl) return { status: "cta", reason: j.reason ?? null };
    return { status: "dead", reason: j.reason ?? null };
  } catch (err) {
    return { status: "fetch_error", msg: String(err).slice(0, 200) };
  }
}

let done = 0, recovered = 0;
for (const { origin, airport } of retryQueue) {
  const r = await probe(origin, airport);
  results[airport].by_origin[origin] = r;
  done++;
  if (!ERROR_STATUSES.has(r.status)) recovered++;
  const detail = r.amount ? `€${r.amount}` : r.reason ?? r.msg ?? r.code ?? "";
  console.log(`[${String(done).padStart(3)}/${retryQueue.length}] ${origin}→${airport}  ${r.status.padEnd(10)}  ${detail}`);
  await new Promise((r) => setTimeout(r, RATE_LIMIT_MS));
}

fs.writeFileSync(IN_PATH, JSON.stringify(data, null, 2));
console.log(`\nRecovered ${recovered}/${retryQueue.length}. Updated ${IN_PATH}.\n`);

// Reuse summary logic
const uniqueAirports = Object.keys(results);
function summarize(origin) {
  const buckets = { duffel: 0, estimate: 0, cta: 0, dead: 0, error: 0 };
  let spotsCovered = 0, spotsLost = 0;
  for (const airport of uniqueAirports) {
    const r = results[airport].by_origin[origin];
    const s = r.status;
    const n = results[airport].spots;
    if (s === "duffel") { buckets.duffel++; spotsCovered += n; }
    else if (s === "estimate") { buckets.estimate++; spotsCovered += n; }
    else if (s === "cta") { buckets.cta++; spotsLost += n; }
    else if (s === "dead") { buckets.dead++; spotsLost += n; }
    else { buckets.error++; }
  }
  return { buckets, spotsCovered, spotsLost };
}

const TOTAL_SPOTS = Object.values(results).reduce((s, e) => s + e.spots, 0);
const tot = uniqueAirports.length;
const pct = (n) => `${((n / tot) * 100).toFixed(1)}%`;

console.log("=== Final Coverage Summary ===");
for (const origin of origins) {
  const s = summarize(origin);
  console.log(`\nFrom ${origin}:`);
  console.log(`  Duffel live:    ${String(s.buckets.duffel).padStart(3)} airports (${pct(s.buckets.duffel)})`);
  console.log(`  Estimate:       ${String(s.buckets.estimate).padStart(3)} airports (${pct(s.buckets.estimate)})`);
  console.log(`  CTA-only:       ${String(s.buckets.cta).padStart(3)} airports (${pct(s.buckets.cta)})`);
  console.log(`  Dead (no link): ${String(s.buckets.dead).padStart(3)} airports (${pct(s.buckets.dead)})`);
  console.log(`  Errors:         ${String(s.buckets.error).padStart(3)} airports`);
  console.log(`  Spots covered:  ${s.spotsCovered}/${TOTAL_SPOTS} (${((s.spotsCovered / TOTAL_SPOTS) * 100).toFixed(1)}%)`);
}

console.log("\n=== All airports failing from BOTH origins (CTA/dead) ===");
const airportToSpots = {};
for (const [airport, entry] of Object.entries(results)) {
  airportToSpots[airport] = entry.spots;
}
const failures = [];
for (const airport of uniqueAirports) {
  const r = results[airport].by_origin;
  const allFail = origins.every((o) => ["cta", "dead"].includes(r[o]?.status));
  if (allFail) failures.push({ airport, spots: airportToSpots[airport] });
}
failures.sort((a, b) => b.spots - a.spots);
console.log(`Total: ${failures.length} airports, ${failures.reduce((s, f) => s + f.spots, 0)} spots`);
for (const f of failures) {
  console.log(`  ${f.airport}  ${f.spots} spots`);
}
