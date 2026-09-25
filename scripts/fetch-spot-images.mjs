#!/usr/bin/env node
/**
 * Fetches royalty-free Wikimedia Commons photos for kite spots that do not
 * already have a hero image, and merges them into
 * src/lib/spot-images.generated.json.
 *
 * Keys are KiteSpot.id (the resolver in src/lib/spot-images.ts looks up by
 * id, not locationSlug). Existing entries (Notion covers, local files) are
 * left untouched unless --force is passed.
 *
 * Sources, in order:
 *   1. Wikipedia page media-list (lead photo) → Commons license check
 *   2. Commons text search (place + country)
 *   3. Commons geosearch around the spot lat/lon
 *
 * Only CC0 / Public Domain / CC BY / CC BY-SA stills are kept (commercial
 * use with attribution). NC, ND, and fair-use files are skipped.
 *
 *   node scripts/fetch-spot-images.mjs
 *   node scripts/fetch-spot-images.mjs --limit 20
 *   node scripts/fetch-spot-images.mjs --ids kalpitiya-lagoon,tarifa
 *   node scripts/fetch-spot-images.mjs --dry
 */

import { readFileSync, writeFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, "..");
const srcPath = resolve(repo, "src/lib/spots-data.ts");
const outPath = resolve(repo, "src/lib/spot-images.generated.json");

const WP_MEDIA = "https://en.wikipedia.org/api/rest_v1/page/media-list";
const WP_SEARCH =
  "https://en.wikipedia.org/w/api.php?action=opensearch&format=json&limit=3&search=";
const COMMONS = "https://commons.wikimedia.org/w/api.php";

const UA = "TheWindMarket/1.0 (https://www.thewindmarket.com; catalog imagery; royalty-free Commons fetch)";

const SKIP_PATTERNS = [
  /flag/i, /coat[\s_-]+of[\s_-]+arms/i, /brasao/i, /bandeira/i,
  /seal\b/i, /emblem/i, /logo/i, /icon/i, /blason/i, /escudo/i,
  /map\b/i, /mapa/i, /plano/i, /location[\s_-]*map/i, /locator/i,
  /diagram/i, /satellite/i, /orthophoto/i, /dem\b/i, /topograph/i,
  /svg$/i, /\.tif$/i, /\.tiff$/i, /signature/i, /qr[-_]?code/i,
  /pictogram/i, /symbol/i, /banner/i, /infobox/i,
  /portrait/i, /headshot/i, /ww1/i, /world[\s_-]*war/i, /botanical/i,
  /scheffel/i, /cedar[\s_-]*point/i,
];

const ALLOWED_LICENSE = /^(cc0|cc[-\s]?by(?!.*n[cd])|public domain|pd[-_\s]|cc-zero)/i;

/** Wikipedia titles that work better than the catalog name. */
const TITLE_HINTS = {
  "tarifa": "Tarifa",
  "jericoacoara": "Jericoacoara National Park",
  "cumbuco": "Cumbuco",
  "prea-ceara": "Preá",
  "kalpitiya-lagoon": "Kalpitiya",
  "baie-de-sakalava": "Sakalava Bay",
  "fremantle-port-beach": "Fremantle",
  "jeddah-kite-beach": "Obhur Jeddah",
  "mandurah-pyramids-beach": "Mandurah",
  "safety-bay-wa": "Safety Bay, Western Australia",
  "lancelin-wa": "Lancelin, Western Australia",
  "exmouth-wa": "Exmouth, Western Australia",
  "geraldton-ocean-view": "Geraldton",
  "santa-maria-sal-kite": "Santa Maria, Cape Verde",
  "cabarete-kite-beach": "Cabarete",
  "los-roques-kite": "Los Roques archipelago",
  "pichilemu-chile": "Pichilemu",
  "canoa-ecuador": "Canoa, Ecuador",
  "le-morne-mauritius": "Le Morne Brabant",
  "paje-zanzibar": "Paje",
  "dakhla-lagoon-morocco": "Dakhla, Western Sahara",
  "sotavento-fuerteventura": "Jandía",
  "pozo-izquierdo": "Pozo Izquierdo",
  "hood-river-event-site": "Hood River, Oregon",
  "kanaha-maui": "Kahului, Hawaii",
  "el-yaque": "El Yaque",
  "cape-town-blouberg": "Bloubergstrand",
  "maui": "Maui",
  "sal": "Sal, Cape Verde",
  "paracas": "Paracas National Reserve",
  "guincho": "Praia do Guincho",
  "la-ventana": "La Ventana, Baja California Sur",
  "hurghada-el-gouna": "El Gouna",
  "sicily-lo-stagnone": "Stagnone Lagoon",
  "aruba": "Aruba",
  "knokke-belgium": "Knokke-Heist",
  "odessa-ukraine": "Odesa",
  "livingstone-zambia": "Victoria Falls",
  "kariba-zimbabwe": "Lake Kariba",
  "lake-langano-ethiopia": "Lake Langano",
  "luanda-mussulo": "Mussulo",
  "kitava-png": "Trobriand Islands",
  "montserrat-kite": "Montserrat",
  "playa-copa-chile": "La Serena, Chile",
  "punta-tiburon-columbia": "Cartagena, Colombia",
  "sicily-lo-stagnone": "Stagnone Lagoon",
  "leucate-france": "Leucate",
  "hyeres-france": "Hyères",
  "lancelin-wa": "Lancelin",
  "safety-bay-wa": "Safety Bay, Western Australia",
  "jeju-korea": "Jeju Island",
  "seychelles-mahe": "Mahé, Seychelles",
  "hammamet-tunisia": "Hammamet",
  "buzios-brazil": "Armação dos Búzios",
  "brouwersdam-nl": "Brouwersdam",
  "wissant-france": "Wissant",
  "romo-denmark": "Rømø",
  "jeju-hamdeok-west": "Hamdeok Beach",
  "busan-haeundae": "Haeundae",
  "dahab-laguna": "Dahab",
  "nha-trang-vietnam": "Nha Trang",
  "phuket-natai": "Natai Beach",
  "abu-dhabi-yas": "Yas Island",
  "key-west-smathers": "Smathers Beach",
  "grenada-grand-anse": "Grand Anse, Grenada",
  "nassau-junkanoo": "Nassau",
  "bolonia-spain": "Bolonia, Cádiz",
  "lefkada-milos-beach": "Lefkada",
  "karpathos-afratis": "Karpathos",
  "albania-durres": "Durrës",
  "georgia-batumi": "Batumi",
  "canada-magdalen": "Magdalen Islands",
  "ecuador-montanita": "Montañita",
  "lome-togo": "Lomé",
  "mancora-peru": "Máncora",
  "celestun-mexico": "Celestún",
  "kailua-oahu-extra": "Kailua Beach",
  "sal-kite-beach-club": "Santa Maria, Cape Verde",
  "kalpitiya-donkey-point": "Kalpitiya",
  "ras-sudr-egypt": "Ras Sudr",
  "garden-island-wa": "Garden Island, Western Australia",
  "saint-peter-ording": "Sankt Peter-Ording",
  "fehmarn-gollendorf": "Fehmarn",
  "somo-spain": "Somo, Cantabria",
  "naxos-mikri-vigla": "Naxos",
  "naxos-agios-georgios": "Naxos (Greece)",
  "sardinia-punta-trettu": "San Giovanni di Sinis",
  "punta-chame-panama": "Punta Chame",
  "exuma-tropic-of-cancer": "Exuma",
  "antigua-jabberwock": "Antigua",
  "icarai-de-amontada": "Icaraí de Amontada",
  "hurghada-soma-bay-extra": "Soma Bay",
  "alaçati-turkey": "Alaçatı",
  "tarifa-rio-jara": "Tarifa",
  "saipan-micro": "Saipan",
  "ras-al-khaimah-al-hamra": "Al Hamra, Ras Al Khaimah",
  "sidi-rbat": "Sidi Rabat",
  "kremasti": "Kremasti",
  "muiderberg": "Muiderberg",
  "wadi-lahami": "Wadi Lahami",
};

function parseArgs(argv) {
  const args = { force: false, dry: false, limit: Infinity, ids: null };
  for (let i = 2; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--force") args.force = true;
    else if (a === "--dry") args.dry = true;
    else if (a === "--limit") args.limit = Number(argv[++i]);
    else if (a === "--ids") args.ids = new Set(argv[++i].split(",").map((s) => s.trim()).filter(Boolean));
  }
  return args;
}

function parseSpots(source) {
  const start = source.indexOf("export const KITE_SPOTS");
  const locStart = source.indexOf("export const KITE_LOCATIONS");
  const body = source.slice(start, locStart > 0 ? locStart : undefined);
  const out = [];
  const re =
    /\{\s*id:\s*"([^"]+)",\s*locationSlug:\s*"([^"]+)",\s*name:\s*"([^"]+)",\s*country:\s*"([^"]+)",\s*lat:\s*([-\d.]+),\s*lon:\s*([-\d.]+)/g;
  let match;
  while ((match = re.exec(body)) != null) {
    out.push({
      id: match[1],
      locationSlug: match[2],
      name: match[3],
      country: match[4],
      lat: Number(match[5]),
      lon: Number(match[6]),
    });
  }
  return out;
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

async function fetchJson(url) {
  const res = await fetch(url, { headers: { "User-Agent": UA, Accept: "application/json" } });
  if (!res.ok) throw new Error(`${res.status} ${url}`);
  return res.json();
}

function isRealPhotoTitle(title) {
  return !SKIP_PATTERNS.some((rx) => rx.test(title));
}

function licenseOk(shortName) {
  if (!shortName) return false;
  const s = String(shortName).trim();
  if (/\bn[cd]\b|noncommercial|no deriv/i.test(s)) return false;
  if (/fair use/i.test(s)) return false;
  return ALLOWED_LICENSE.test(s);
}

function upscale(url) {
  return url.replace(/\/\d{2,4}px-/, "/1280px-");
}

function commonsCdn(url) {
  return url
    .replace("https://thumb.wikimedia.org/", "https://upload.wikimedia.org/")
    .replace(/\?utm_[^#]+$/i, "");
}

const STOP_TOKENS = new Set([
  "beach", "kite", "lagoon", "island", "the", "and", "extra", "west", "port",
  "point", "bay", "lake", "park", "club", "south", "north", "east",
  "avenue", "street", "gazebo", "atlantis", "theatre", "theater",
]);

function tokensOf(s) {
  return String(s)
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length > 3 && !STOP_TOKENS.has(t));
}

function isRelevant(spot, text) {
  const hay = String(text)
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "");
  const hinted = tokensOf(TITLE_HINTS[spot.id] || "");
  if (hinted.some((t) => hay.includes(t))) return true;
  if (tokensOf(spot.country).some((t) => hay.includes(t))) return true;
  const names = tokensOf(stripParens(spot.name)).filter((t) => t.length > 5);
  if (names.some((t) => hay.includes(t))) {
    if (tokensOf(spot.country).some((t) => hay.includes(t))) return true;
    if (landscapeScore(fileTitle) >= 6) return true;
    return false;
  }
  if (tokensOf(spot.country).some((t) => hay.includes(t)) && landscapeScore(fileTitle) >= 2) return true;
  return false;
}

function absolutize(url) {
  if (!url) return null;
  return url.startsWith("//") ? `https:${url}` : url;
}

function metaField(ext, key) {
  return ext?.[key]?.value ?? null;
}

function landscapeScore(title) {
  let n = 0;
  if (/beach|playa|praia|lagoon|lagune|bay|baie|coast|shore|kite|windsurf|harbour|harbor|port|island|isla|aerial|panorama|skyline|dune|reef|ocean|sea\b/i.test(title)) n += 6;
  if (/city|town|village|mosque|church|street|sunset|sunrise|cliff/i.test(title)) n += 2;
  if (/fish|bird|insect|flower|fungus|portrait|person|museum|stamp|coin|aircraft|car\b/i.test(title)) n -= 4;
  return n;
}

function pickFromImageInfoPages(pages) {
  if (!pages) return null;
  const files = Object.values(pages);
  files.sort((a, b) => {
    const ds = landscapeScore(b.title ?? "") - landscapeScore(a.title ?? "");
    if (ds !== 0) return ds;
    return (b.imageinfo?.[0]?.size ?? 0) - (a.imageinfo?.[0]?.size ?? 0);
  });
  for (const page of files) {
    const title = page.title ?? "";
    if (!isRealPhotoTitle(title)) continue;
    const info = page.imageinfo?.[0];
    if (!info) continue;
    const mime = info.mime ?? "";
    if (!/^image\/(jpeg|png|webp)$/i.test(mime)) continue;
    if ((info.width ?? 0) > 0 && info.width < 640) continue;
    const ext = info.extmetadata ?? {};
    const license = metaField(ext, "LicenseShortName") ?? metaField(ext, "License");
    if (!licenseOk(license)) continue;
    const url = commonsCdn(absolutize(info.thumburl || info.url));
    if (!url || !url.includes("upload.wikimedia.org")) continue;
    return {
      url: upscale(url),
      source: "wikimedia",
      title,
      license: license ?? "unknown",
    };
  }
  return null;
}

async function commonsImageInfo(titles) {
  const clean = titles.filter(Boolean).map((t) => (t.startsWith("File:") ? t : `File:${t}`));
  if (clean.length === 0) return null;
  const params = new URLSearchParams({
    action: "query",
    format: "json",
    origin: "*",
    prop: "imageinfo",
    titles: clean.slice(0, 20).join("|"),
    iiprop: "url|mime|size|extmetadata",
    iiurlwidth: "1280",
  });
  const json = await fetchJson(`${COMMONS}?${params}`);
  return pickFromImageInfoPages(json.query?.pages);
}

async function wikipediaLeadFiles(title) {
  try {
    const json = await fetchJson(`${WP_MEDIA}/${encodeURIComponent(title)}`);
    const items = (json.items || []).filter(
      (i) => i.type === "image" && isRealPhotoTitle(i.title ?? ""),
    );
    if (items.length === 0) return [];
    const lead = items.find((i) => i.leadImage);
    const rest = items.filter((i) => i !== lead);
    return [lead, ...rest].filter(Boolean).map((i) => i.title).slice(0, 8);
  } catch {
    return [];
  }
}

async function resolveWikiTitle(query) {
  try {
    const [, titles] = await fetchJson(`${WP_SEARCH}${encodeURIComponent(query)}`);
    return titles?.[0] ?? null;
  } catch {
    return null;
  }
}

async function commonsSearch(query) {
  const params = new URLSearchParams({
    action: "query",
    format: "json",
    origin: "*",
    generator: "search",
    gsrsearch: query,
    gsrnamespace: "6",
    gsrlimit: "12",
    prop: "imageinfo",
    iiprop: "url|mime|size|extmetadata",
    iiurlwidth: "1280",
  });
  try {
    const json = await fetchJson(`${COMMONS}?${params}`);
    return pickFromImageInfoPages(json.query?.pages);
  } catch {
    return null;
  }
}

async function commonsGeo(lat, lon) {
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
  const params = new URLSearchParams({
    action: "query",
    format: "json",
    origin: "*",
    list: "geosearch",
    gscoord: `${lat}|${lon}`,
    gsradius: "10000",
    gslimit: "12",
    gsnamespace: "6",
  });
  try {
    const json = await fetchJson(`${COMMONS}?${params}`);
    const titles = (json.query?.geosearch ?? []).map((r) => r.title);
    if (titles.length === 0) return null;
    return commonsImageInfo(titles);
  } catch {
    return null;
  }
}

async function lookup(spot) {
  const hinted = TITLE_HINTS[spot.id];
  const wikiCandidates = [
    hinted,
    `${spot.name}, ${spot.country}`,
    spot.name,
  ].filter(Boolean);

  for (const title of wikiCandidates) {
    const files = await wikipediaLeadFiles(title);
    await sleep(80);
    if (files.length === 0) continue;
    const hit = await commonsImageInfo(files);
    await sleep(80);
    if (hit && isRelevant(spot, hit.title)) return { ...hit, via: `wikipedia:${title}` };
  }

  const searched = await resolveWikiTitle(`${spot.name} ${spot.country}`);
  await sleep(80);
  if (searched) {
    const files = await wikipediaLeadFiles(searched);
    await sleep(80);
    if (files.length) {
      const hit = await commonsImageInfo(files);
      await sleep(80);
      if (hit && isRelevant(spot, hit.title)) return { ...hit, via: `search:${searched}` };
    }
  }

  const queries = [
    hinted,
    `${spot.name} ${spot.country}`,
    `${spot.name} ${spot.country} beach`,
    `${spot.name} lagoon`,
  ].filter(Boolean);
  for (const q of queries) {
    const hit = await commonsSearch(q);
    await sleep(80);
    if (hit && isRelevant(spot, hit.title)) return { ...hit, via: `commons:${q}` };
  }

  const geo = await commonsGeo(spot.lat, spot.lon);
  await sleep(80);
  if (geo && landscapeScore(geo.title) >= 2) return { ...geo, via: "geosearch" };

  return null;
}

function stripParens(name) {
  return name.replace(/\s*\([^)]*\)\s*/g, " ").trim();
}

async function main() {
  const args = parseArgs(process.argv);
  const spots = parseSpots(readFileSync(srcPath, "utf8"));
  let existing = {};
  try {
    existing = JSON.parse(readFileSync(outPath, "utf8"));
  } catch {
    existing = {};
  }

  let work = spots.filter((s) => args.force || !existing[s.id]?.url);
  if (args.ids) work = work.filter((s) => args.ids.has(s.id));
  work = work.slice(0, Number.isFinite(args.limit) ? args.limit : work.length);

  console.log(
    `Catalog ${spots.length} spots; existing images ${Object.keys(existing).length}; fetching ${work.length}` +
      (args.dry ? " (dry)" : ""),
  );

  const out = { ...existing };
  const misses = [];
  let added = 0;

  for (const spot of work) {
    const querySpot = { ...spot, name: stripParens(spot.name) };
    const hit = await lookup(querySpot);
    if (hit) {
      out[spot.id] = {
        url: hit.url,
        source: "wikimedia",
        title: hit.title,
        license: hit.license,
      };
      added += 1;
      console.log(`  OK  ${spot.id}  (${hit.license}; ${hit.via})`);
    } else {
      misses.push(spot.id);
      console.log(`  --  ${spot.id}`);
    }
  }

  const ordered = {};
  for (const key of Object.keys(out).sort()) ordered[key] = out[key];

  if (!args.dry) {
    writeFileSync(outPath, JSON.stringify(ordered, null, 2) + "\n");
  }
  console.log(`\nAdded ${added}. File now has ${Object.keys(ordered).length} entries.`);
  if (misses.length) {
    console.log(`Missed ${misses.length}: ${misses.slice(0, 40).join(", ")}${misses.length > 40 ? "…" : ""}`);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
