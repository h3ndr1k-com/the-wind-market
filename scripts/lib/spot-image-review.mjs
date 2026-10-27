/**
 * Helpers for the spot-hero review queue: merge audit+vision, CSV/HTML,
 * and apply keep|placeholder / SEO renames.
 */

import { createHash } from "node:crypto";
import { copyFile, mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { basename, dirname, extname, resolve, sep } from "node:path";
import sharp from "sharp";
import {
  decideReviewAction,
  mergeVisionIntoFlags,
} from "./spot-image-audit-rules.mjs";

const UA =
  "TheWindMarket/1.0 (https://www.thewindmarket.com; spot hero review apply)";

export function csvEscape(value) {
  const s = String(value ?? "");
  if (/[",\n\r]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

export function buildDecisionRows(auditSpots, visionById = {}) {
  const rows = [];
  for (const spot of auditSpots ?? []) {
    const visionRow = visionById[spot.id];
    const vision = visionRow?.vision ?? null;
    const flags = mergeVisionIntoFlags(spot.flags ?? [], vision);
    const suggested = decideReviewAction(flags);
    const status = suggested === "placeholder" ? "auto" : suggested === "keep" ? "keep" : "pending";
    rows.push({
      id: spot.id,
      name: spot.title || spot.id,
      url: spot.url,
      resolvedFrom: spot.resolvedFrom,
      source: spot.source,
      license: spot.license ?? "",
      width: spot.width,
      height: spot.height,
      bytes: spot.bytes,
      flags: flags.map((f) => f.reason),
      flagDetails: flags.map((f) => f.detail).filter(Boolean).join(" | "),
      visionSafety: vision?.safety ?? "",
      visionQuality: vision?.quality1to5 ?? "",
      visionSubject: vision?.subject ?? "",
      visionPlaceFit: vision?.placeFit ?? "",
      suggested,
      action: suggested === "review" ? "" : suggested,
      status,
    });
  }
  rows.sort((a, b) => {
    const rank = { auto: 0, pending: 1, keep: 2 };
    return (
      (rank[a.status] ?? 9) - (rank[b.status] ?? 9) ||
      b.flags.length - a.flags.length ||
      a.id.localeCompare(b.id)
    );
  });
  return rows;
}

export function decisionsToCsv(rows) {
  const header = [
    "id",
    "suggested",
    "action",
    "status",
    "flags",
    "url",
    "source",
    "license",
    "width",
    "height",
    "bytes",
    "visionSafety",
    "visionQuality",
    "visionSubject",
    "visionPlaceFit",
    "flagDetails",
  ];
  const lines = [header.join(",")];
  for (const row of rows) {
    lines.push(
      [
        row.id,
        row.suggested,
        row.action,
        row.status,
        row.flags.join("|"),
        row.url,
        row.source,
        row.license,
        row.width ?? "",
        row.height ?? "",
        row.bytes ?? "",
        row.visionSafety,
        row.visionQuality,
        row.visionSubject,
        row.visionPlaceFit,
        row.flagDetails,
      ]
        .map(csvEscape)
        .join(","),
    );
  }
  return `${lines.join("\n")}\n`;
}

export function decisionsToHtml(rows, { title = "Spot hero review queue" } = {}) {
  const pending = rows.filter((r) => r.status === "pending");
  const auto = rows.filter((r) => r.status === "auto");
  const keep = rows.filter((r) => r.status === "keep");
  const card = (row) => {
    const flags = row.flags.join(", ") || "(none)";
    const thumb = String(row.url || "").replace(/"/g, "&quot;");
    return `<article class="card" data-id="${escapeHtml(row.id)}">
  <img src="${thumb}" alt="${escapeHtml(row.id)}" loading="lazy" width="320" height="180" />
  <h3>${escapeHtml(row.id)}</h3>
  <p class="meta">${escapeHtml(row.source || "")} · ${row.width || "?"}×${row.height || "?"} · ${row.bytes || "?"} B</p>
  <p class="flags"><strong>${escapeHtml(row.suggested)}</strong> — ${escapeHtml(flags)}</p>
  <p class="detail">${escapeHtml(row.flagDetails || "")}</p>
  <p class="vision">${escapeHtml(
    [row.visionSafety, row.visionSubject, row.visionPlaceFit, row.visionQuality && `q${row.visionQuality}`]
      .filter(Boolean)
      .join(" · "),
  )}</p>
</article>`;
  };
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<title>${escapeHtml(title)}</title>
<style>
  :root { color-scheme: light; font-family: ui-sans-serif, system-ui, sans-serif; }
  body { margin: 0; padding: 1.5rem; background: #f4f7fb; color: #102033; }
  h1 { font-size: 1.4rem; margin: 0 0 .5rem; }
  .summary { margin-bottom: 1.25rem; color: #40566f; }
  h2 { margin: 1.5rem 0 .75rem; font-size: 1.1rem; }
  .grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(280px, 1fr)); gap: 1rem; }
  .card { background: #fff; border: 1px solid #d7e0ea; border-radius: 10px; padding: .75rem; }
  .card img { width: 100%; height: 160px; object-fit: cover; border-radius: 6px; background: #dde5ee; }
  .card h3 { margin: .6rem 0 .25rem; font-size: .95rem; }
  .meta, .detail, .vision, .flags { margin: .2rem 0; font-size: .8rem; color: #40566f; }
  .flags strong { color: #0b3b6e; }
</style>
</head>
<body>
  <h1>${escapeHtml(title)}</h1>
  <p class="summary">Auto placeholder ${auto.length} · pending review ${pending.length} · clean keep ${keep.length}</p>
  <h2>Pending review (mark action=keep|placeholder in CSV)</h2>
  <div class="grid">${pending.map(card).join("\n") || "<p>None</p>"}</div>
  <h2>Auto placeholder</h2>
  <div class="grid">${auto.map(card).join("\n") || "<p>None</p>"}</div>
  <h2>Keep (no change)</h2>
  <div class="grid">${keep.slice(0, 60).map(card).join("\n") || "<p>None</p>"}</div>
</body>
</html>
`;
}

function escapeHtml(s) {
  return String(s)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/** Parse a simple CSV with header row (handles quoted commas). */
export function parseCsv(text) {
  const rows = [];
  const lines = String(text).replace(/^\uFEFF/, "").split(/\r?\n/);
  if (lines.length === 0) return rows;
  const header = splitCsvLine(lines[0]);
  for (const line of lines.slice(1)) {
    if (!line.trim()) continue;
    const cols = splitCsvLine(line);
    const obj = {};
    for (let i = 0; i < header.length; i += 1) obj[header[i]] = cols[i] ?? "";
    rows.push(obj);
  }
  return rows;
}

function splitCsvLine(line) {
  const out = [];
  let cur = "";
  let inQuotes = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (inQuotes) {
      if (ch === '"' && line[i + 1] === '"') {
        cur += '"';
        i += 1;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cur += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      out.push(cur);
      cur = "";
    } else {
      cur += ch;
    }
  }
  out.push(cur);
  return out;
}

/**
 * Patch MANUAL_OVERRIDES in spot-images.ts so listed ids resolve to the
 * Unsplash placeholder URL string (parseManualOverrides only reads literals).
 */
export function upsertPlaceholderOverrides(source, spotIds, placeholder) {
  const ids = [...new Set(spotIds)].filter(Boolean).sort();
  if (ids.length === 0) return { source, added: [] };
  if (!placeholder) throw new Error("placeholder URL required");
  const start = source.indexOf("const MANUAL_OVERRIDES");
  if (start < 0) throw new Error("MANUAL_OVERRIDES not found");
  const brace = source.indexOf("{", start);
  const end = source.indexOf("};", brace);
  if (brace < 0 || end < 0) throw new Error("MANUAL_OVERRIDES block not found");
  let block = source.slice(brace + 1, end);
  const added = [];
  const valueLiteral = JSON.stringify(placeholder);
  for (const id of ids) {
    const keyLiteral = JSON.stringify(id);
    const keyRx = new RegExp(`${escapeRegExp(keyLiteral)}\\s*:`);
    if (keyRx.test(block)) {
      block = block.replace(
        new RegExp(`(${escapeRegExp(keyLiteral)}\\s*:\\s*)(?:"(?:\\\\.|[^"\\\\])*"|PLACEHOLDER)`),
        `$1${valueLiteral}`,
      );
      continue;
    }
    block = `${block.replace(/\s*$/, "")}\n  ${keyLiteral}: ${valueLiteral},\n`;
    added.push(id);
  }
  return { source: `${source.slice(0, brace + 1)}${block}${source.slice(end)}`, added };
}

function escapeRegExp(s) {
  return String(s).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function seoLocalPath(spotId, ext = ".jpg") {
  const safeExt = /^\.(jpe?g|png|webp)$/i.test(ext) ? ext.toLowerCase() : ".jpg";
  return `/images/spots/${spotId}${safeExt === ".jpeg" ? ".jpg" : safeExt}`;
}

export function needsSeoRename(url, spotId) {
  if (typeof url !== "string" || !url.startsWith("/images/spots/")) return false;
  const base = basename(url);
  const stem = base.replace(/\.(jpe?g|png|webp|gif)$/i, "");
  return stem !== spotId;
}

export async function downloadRemoteToPublic(repoRoot, url, spotId, { cacheDir } = {}) {
  const ext = guessExt(url);
  const publicRel = seoLocalPath(spotId, ext);
  const abs = resolve(repoRoot, "public", publicRel.replace(/^\//, ""));
  await mkdir(dirname(abs), { recursive: true });
  let buf;
  if (cacheDir) {
    const cached = resolve(cacheDir, createHash("sha1").update(url).digest("hex"));
    try {
      buf = await readFile(cached);
    } catch {
      buf = null;
    }
  }
  if (!buf) {
    const res = await fetch(url, {
      headers: { "User-Agent": UA, Accept: "image/*,*/*" },
      redirect: "follow",
      signal: AbortSignal.timeout(60_000),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status} downloading ${url}`);
    buf = Buffer.from(await res.arrayBuffer());
    if (cacheDir) {
      await mkdir(cacheDir, { recursive: true });
      await writeFile(resolve(cacheDir, createHash("sha1").update(url).digest("hex")), buf);
    }
  }
  // Normalize to JPEG when source is remote Commons for stable SEO names.
  if (ext === ".jpg") {
    const jpeg = await sharp(buf, { failOn: "none", animated: false })
      .rotate()
      .jpeg({ quality: 82, mozjpeg: true })
      .toBuffer();
    await writeFile(abs, jpeg);
  } else {
    await writeFile(abs, buf);
  }
  return publicRel;
}

function guessExt(url) {
  try {
    const path = new URL(url).pathname;
    const ext = extname(path).toLowerCase();
    if (/\.(jpe?g|png|webp)$/i.test(ext)) return ext === ".jpeg" ? ".jpg" : ext;
  } catch {
    /* ignore */
  }
  return ".jpg";
}

export async function renameLocalHero(repoRoot, url, spotId) {
  if (!needsSeoRename(url, spotId)) return url;
  const root = resolve(repoRoot, "public");
  const from = resolve(root, url.replace(/^\//, ""));
  if (!from.startsWith(root + sep) && from !== root) {
    throw new Error(`path escapes public: ${url}`);
  }
  const ext = extname(from) || ".jpg";
  const toRel = seoLocalPath(spotId, ext);
  const to = resolve(root, toRel.replace(/^\//, ""));
  if (from === to) return toRel;
  await mkdir(dirname(to), { recursive: true });
  try {
    await rename(from, to);
  } catch {
    await copyFile(from, to);
  }
  return toRel;
}

export function updateGeneratedEntry(generated, spotId, patch) {
  const next = { ...generated };
  if (patch == null) {
    delete next[spotId];
    return next;
  }
  next[spotId] = { ...(next[spotId] || {}), ...patch };
  return next;
}
