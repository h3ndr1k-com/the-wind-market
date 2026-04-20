#!/usr/bin/env node
/**
 * Fetches Wikipedia thumbnail images for every location in KITE_LOCATIONS
 * and writes results to src/lib/spot-images.generated.json.
 *
 * Uses the REST media-list endpoint (all images on the page) rather than the
 * summary endpoint (which often returns a map SVG or no image at all). Filters
 * out flags, coats of arms, maps, and diagrams, then picks the first real photo.
 *
 * Run once (and re-run when spots change) with:
 *   node scripts/fetch-spot-images.mjs
 */

import { readFileSync, writeFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, "..");

const src = readFileSync(resolve(repo, "src/lib/spots-data.ts"), "utf8");
const outPath = resolve(repo, "src/lib/spot-images.generated.json");

const MEDIA_LIST = "https://en.wikipedia.org/api/rest_v1/page/media-list";
const OPENSEARCH =
  "https://en.wikipedia.org/w/api.php?action=opensearch&format=json&limit=3&search=";

const UA = "KiteApp/0.1 (imagery build)";

// Titles on the image page that indicate a diagram/flag/seal/icon rather than
// a location photo. Matched case-insensitively against the file title.
const SKIP_PATTERNS = [
  /flag/i, /coat[\s_-]+of[\s_-]+arms/i, /brasao/i, /bandeira/i,
  /seal\b/i, /emblem/i, /logo/i, /icon/i, /blason/i, /escudo/i,
  /map\b/i, /mapa/i, /plano/i, /location[\s_-]*map/i, /locator/i,
  /\.svg$/i, /\.tif$/i,
];

// Targeted title overrides — many famous kite spots live under a different
// Wikipedia title than the plain location name. Keyed by spot slug so the
// manual override is visible next to the data it fixes.
const TITLE_HINTS = {
  "tarifa": "Tarifa",
  "jericoacoara": "Jericoacoara National Park",
  "cumbuco": "Cumbuco",
  "prea": "Preá",
  "atins": "Lençóis Maranhenses National Park",
  "paracas": "Paracas National Reserve",
  "los-roques": "Los Roques archipelago",
  "cabo-de-la-vela": "Cabo de la Vela",
  "maui-kanaha": "Kahului, Hawaii",
  "oahu-kailua": "Kailua, Honolulu County, Hawaii",
  "hood-river": "Hood River, Oregon",
  "outer-banks": "Outer Banks",
  "florida-keys": "Florida Keys",
  "corpus-christi": "Corpus Christi, Texas",
  "san-francisco-bay": "San Francisco Bay",
  "la-ventana": "La Ventana, Baja California Sur",
  "nicaragua-lake": "Lake Nicaragua",
  "las-terrenas": "Las Terrenas",
  "aruba": "Aruba",
  "turks-caicos": "Turks and Caicos Islands",
  "barbados-silver-sands": "Silver Sands, Barbados",
  "tobago-pigeon-point": "Pigeon Point Heritage Park",
  "mauritius-le-morne": "Le Morne Brabant",
  "zanzibar-paje": "Paje",
  "hurghada-el-gouna": "El Gouna",
  "madagascar-emerald-sea": "Diego Suarez Bay",
  "phuket-chalong": "Chalong Bay",
  "lombok-ekas": "Lombok",
  "okinawa-ikei": "Ikei Island",
  "exmouth": "Exmouth, Western Australia",
  "sydney-kurnell": "Kurnell, New South Wales",
  "new-zealand-tawharanui": "Tawharanui Regional Park",
  "guincho": "Praia do Guincho",
  "algarve": "Algarve",
  "sardinia-porto-pollo": "Palau, Sardinia",
  "sicily-lo-stagnone": "Marsala",
  "cumbuco": "Caucaia",
  "barbados-silver-sands": "Barbados",
  "tobago-pigeon-point": "Tobago",
  "zanzibar-paje": "Zanzibar",
  "phuket-chalong": "Phuket Province",
  "okinawa-ikei": "Okinawa Island",
  "la-ventana": "La Paz, Baja California Sur",
};

function parseLocations(source) {
  const out = [];
  const re = /slug:\s*"([^"]+)"/g;
  let match;
  while ((match = re.exec(source)) != null) {
    const slug = match[1];
    const tail = source.slice(match.index, match.index + 600);
    const name = /name:\s*"([^"]+)"/.exec(tail)?.[1];
    const country = /country:\s*"([^"]+)"/.exec(tail)?.[1];
    if (name && country) out.push({ slug, name, country });
  }
  return out;
}

async function fetchJson(url) {
  const res = await fetch(url, { headers: { "User-Agent": UA, Accept: "application/json" } });
  if (!res.ok) throw new Error(`${res.status}`);
  return res.json();
}

function isRealPhoto(title) {
  return !SKIP_PATTERNS.some((rx) => rx.test(title));
}

function upscale(url) {
  // Turn a 500px thumbnail URL into a 1280px one for higher-res hero display.
  return url.replace(/\/\d{2,4}px-/, "/1280px-");
}

async function mediaListImage(title) {
  try {
    const json = await fetchJson(`${MEDIA_LIST}/${encodeURIComponent(title)}`);
    const items = (json.items || []).filter(
      (i) => i.type === "image" && isRealPhoto(i.title),
    );
    if (items.length === 0) return null;
    // Prefer the lead image when present and real; otherwise first gallery image.
    const lead = items.find((i) => i.leadImage) ?? items[0];
    const srcset = lead.srcset ?? [];
    // Highest scale listed is usually 2x; take it.
    const best = srcset[srcset.length - 1]?.src ?? srcset[0]?.src;
    if (!best) return null;
    const full = best.startsWith("//") ? `https:${best}` : best;
    return upscale(full);
  } catch {
    return null;
  }
}

async function resolveTitle(query) {
  try {
    const [, titles] = await fetchJson(`${OPENSEARCH}${encodeURIComponent(query)}`);
    return titles?.[0] ?? null;
  } catch {
    return null;
  }
}

async function lookup(loc) {
  const hinted = TITLE_HINTS[loc.slug];
  const candidates = [
    hinted,
    `${loc.name}, ${loc.country}`,
    loc.name,
    `${loc.name} ${loc.country}`,
  ].filter(Boolean);

  for (const title of candidates) {
    const url = await mediaListImage(title);
    if (url) return { url, via: title };
  }

  const resolved = await resolveTitle(`${loc.name} ${loc.country} beach`);
  if (resolved) {
    const url = await mediaListImage(resolved);
    if (url) return { url, via: `search:${resolved}` };
  }
  return null;
}

async function main() {
  const locations = parseLocations(src);
  console.log(`Found ${locations.length} locations. Fetching…`);

  const out = {};
  const misses = [];

  for (const loc of locations) {
    const hit = await lookup(loc);
    if (hit) {
      out[loc.slug] = { url: hit.url, source: "wikipedia", title: hit.via };
      console.log(`  OK  ${loc.slug} (via ${hit.via})`);
    } else {
      misses.push(loc.slug);
      console.log(`  --  ${loc.slug}`);
    }
    await new Promise((r) => setTimeout(r, 120));
  }

  writeFileSync(outPath, JSON.stringify(out, null, 2) + "\n");
  console.log(`\nWrote ${Object.keys(out).length} entries to ${outPath}`);
  if (misses.length) {
    console.log(`Missed ${misses.length}: ${misses.join(", ")}`);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
