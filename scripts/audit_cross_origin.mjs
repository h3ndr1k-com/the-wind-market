#!/usr/bin/env node
// Quick cross-origin spot-check on the 34 airports that failed from YUL+AMS.
// Tests each from JFK, BER, LHR to see if the gap is destination-side
// (same gap from every origin) or origin-side (gap shifts per origin).
//
// If destination-side: estimates are valuable everywhere
// If origin-side: estimates need to be origin-region-aware

import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO = path.resolve(__dirname, "..");

const PRIOR = JSON.parse(fs.readFileSync(path.join(REPO, ".tmp", "flight-coverage-audit.json"), "utf8"));
const NEW_ORIGINS = ["JFK", "BER", "LHR"];
const OUT = path.join(REPO, ".tmp", "flight-coverage-crossorigin.json");

function readEnv() {
  const out = {};
  for (const line of fs.readFileSync(path.join(REPO, ".env.local"), "utf8").split("\n")) {
    const m = line.match(/^([A-Z_][A-Z0-9_]*)=(.*)$/);
    if (m) out[m[1]] = m[2].replace(/^["']|["']$/g, "");
  }
  return out;
}
const env = readEnv();
const COOKIE = `wind_gate=${crypto.createHash("sha256").update(`${env.GATE_PASSWORD}:${env.GATE_SECRET}`).digest("hex")}`;

// Pull the 34 failing-from-both airports (using cta + dead statuses)
const fails = [];
for (const [airport, entry] of Object.entries(PRIOR.results)) {
  const r = entry.by_origin;
  if (["cta", "dead"].includes(r.YUL?.status) && ["cta", "dead"].includes(r.AMS?.status)) {
    fails.push(airport);
  }
}
console.log(`Testing ${fails.length} airports × ${NEW_ORIGINS.length} new origins = ${fails.length * NEW_ORIGINS.length} calls`);

async function probe(origin, dest) {
  const url = new URL(`http://localhost:3000/api/flights/price`);
  url.searchParams.set("origin", origin);
  url.searchParams.set("destination", dest);
  url.searchParams.set("depart", PRIOR.depart);
  url.searchParams.set("return", PRIOR.return);
  url.searchParams.set("currency", "EUR");
  try {
    const r = await fetch(url.toString(), { headers: { Cookie: COOKIE }, redirect: "manual" });
    if (r.status === 307 || r.status === 302) return { status: "gated" };
    if (!r.ok) return { status: "http_error", code: r.status };
    const j = await r.json();
    if (j.amount && j.isEstimate) return { status: "estimate", amount: j.amount };
    if (j.amount) return { status: "duffel", amount: j.amount };
    if (j.deepLinkUrl) return { status: "cta" };
    return { status: "dead" };
  } catch (err) {
    return { status: "fetch_error", msg: String(err).slice(0, 100) };
  }
}

const out = {};
let done = 0;
const total = fails.length * NEW_ORIGINS.length;
for (const airport of fails) {
  out[airport] = {};
  for (const origin of NEW_ORIGINS) {
    const r = await probe(origin, airport);
    out[airport][origin] = r;
    done++;
    const detail = r.amount ? `€${r.amount}` : r.code ?? r.msg ?? "";
    console.log(`[${String(done).padStart(3)}/${total}] ${origin}→${airport}  ${r.status.padEnd(10)}  ${detail}`);
    await new Promise((res) => setTimeout(res, 900));
  }
}

fs.writeFileSync(OUT, JSON.stringify(out, null, 2));

// Summary
console.log("\n=== Cross-origin result ===");
let allOriginFail = 0;
let recoveredByNewOrigin = 0;
const recoveredAirports = [];
for (const airport of fails) {
  const allOrigins = [...NEW_ORIGINS, "YUL", "AMS"];
  const allFail = NEW_ORIGINS.every((o) => ["cta", "dead", "http_error", "fetch_error"].includes(out[airport][o]?.status));
  if (allFail) {
    allOriginFail++;
  } else {
    recoveredByNewOrigin++;
    const recoverers = NEW_ORIGINS.filter((o) => out[airport][o]?.status === "duffel");
    recoveredAirports.push({ airport, recoverers });
  }
}
console.log(`\nAirports failing from ALL 5 origins (YUL/AMS/JFK/BER/LHR): ${allOriginFail}/${fails.length}`);
console.log(`Airports recovered by at least one new origin: ${recoveredByNewOrigin}/${fails.length}`);
if (recoveredAirports.length > 0) {
  console.log("\nRecovered:");
  for (const r of recoveredAirports) {
    console.log(`  ${r.airport}  via ${r.recoverers.join(",")}`);
  }
}
