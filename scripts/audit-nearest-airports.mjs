#!/usr/bin/env node
// Flag kite spots whose nearestAirport is >150 km from the spot (using
// curated airport coords), or whose airport has no curated coords (distance
// would only come from spot-mean proxies).
//
// Usage: node scripts/audit-nearest-airports.mjs
// Exit 0 always (informational). Pipe to a file for review.

import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import path from "node:path";

const require = createRequire(import.meta.url);
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");

// Prefer compiled-free TS via tsx when available; otherwise dynamic import of
// the Vitest-friendly path won't work from plain node. Print guidance.
async function main() {
  let flagDistantNearestAirports;
  let KITE_SPOTS;
  let MAX_AIRPORT_DRIVE_KM;
  try {
    // Run under `npx tsx scripts/audit-nearest-airports.mjs` for TS imports.
    const spots = await import(pathToFileURL(path.join(root, "src/lib/spots-data.ts")).href);
    const audit = await import(pathToFileURL(path.join(root, "src/lib/spot-airports.ts")).href);
    KITE_SPOTS = spots.KITE_SPOTS;
    flagDistantNearestAirports = audit.flagDistantNearestAirports;
    MAX_AIRPORT_DRIVE_KM = audit.MAX_AIRPORT_DRIVE_KM;
  } catch (err) {
    console.error(
      "Run with: npx tsx scripts/audit-nearest-airports.mjs\n",
      err instanceof Error ? err.message : err,
    );
    process.exit(1);
  }

  const flags = flagDistantNearestAirports(KITE_SPOTS);
  const tooFar = flags.filter((f) => f.kind === "too_far");
  const unknown = flags.filter((f) => f.kind === "coords_from_spot_means_only");

  console.log(`# nearestAirport distance audit (threshold ${MAX_AIRPORT_DRIVE_KM} km)`);
  console.log(`spots=${KITE_SPOTS.length} too_far=${tooFar.length} coords_unknown=${unknown.length}`);
  console.log("");
  console.log("## too_far");
  for (const f of tooFar.sort((a, b) => (b.distanceKm ?? 0) - (a.distanceKm ?? 0))) {
    console.log(`${f.spotId}\t${f.nearestAirport}\t${f.distanceKm}km\t${f.spotName}`);
  }
  console.log("");
  console.log("## coords_from_spot_means_only (no curated airport lat/lon)");
  const byAirport = new Map();
  for (const f of unknown) {
    const list = byAirport.get(f.nearestAirport) ?? [];
    list.push(f.spotId);
    byAirport.set(f.nearestAirport, list);
  }
  for (const [iata, ids] of [...byAirport.entries()].sort((a, b) => b[1].length - a[1].length)) {
    console.log(`${iata}\t${ids.length} spots\t${ids.slice(0, 5).join(",")}${ids.length > 5 ? "…" : ""}`);
  }
}

main();
