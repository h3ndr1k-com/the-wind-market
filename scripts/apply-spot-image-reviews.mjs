#!/usr/bin/env node
/**
 * Apply keep|placeholder decisions from the review queue.
 *
 * Reads scripts/out/spot-image-decisions.json (or a marked CSV via --csv).
 * - placeholder: MANUAL_OVERRIDES → Unsplash placeholder; strip bad generated URL
 * - keep: SEO-rename local files to /images/spots/<spot-id>.*; download approved
 *   remote Wikimedia heroes into that path and rewrite generated.json
 *
 *   node scripts/apply-spot-image-reviews.mjs --auto-only
 *   node scripts/apply-spot-image-reviews.mjs --csv scripts/out/spot-image-review.csv
 *   npm run spots:apply -- --auto-only
 */

import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import {
  parseManualOverrides,
  parsePlaceholder,
} from "./lib/spot-image-audit-rules.mjs";
import {
  downloadRemoteToPublic,
  needsSeoRename,
  parseCsv,
  renameLocalHero,
  updateGeneratedEntry,
  upsertPlaceholderOverrides,
} from "./lib/spot-image-review.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, "..");
const outDir = resolve(repo, "scripts/out");
const decisionsPath = resolve(outDir, "spot-image-decisions.json");
const imagesTsPath = resolve(repo, "src/lib/spot-images.ts");
const generatedPath = resolve(repo, "src/lib/spot-images.generated.json");
const cacheDir = resolve(outDir, "cache");

function parseArgs(argv) {
  const args = {
    autoOnly: false,
    dry: false,
    csv: null,
    help: false,
  };
  for (let i = 2; i < argv.length; i += 1) {
    const token = argv[i];
    if (token === "--help" || token === "-h") args.help = true;
    else if (token === "--auto-only") args.autoOnly = true;
    else if (token === "--dry") args.dry = true;
    else if (token === "--csv") args.csv = argv[(i += 1)];
    else throw new Error(`Unknown argument ${token}`);
  }
  return args;
}

function invokedDirectly() {
  const entry = process.argv[1];
  if (!entry) return false;
  return import.meta.url === pathToFileURL(resolve(entry)).href;
}

function normalizeAction(raw) {
  const a = String(raw ?? "")
    .trim()
    .toLowerCase();
  if (a === "placeholder" || a === "keep") return a;
  return "";
}

async function loadDecisions(args) {
  if (args.csv) {
    const rows = parseCsv(await readFile(resolve(repo, args.csv), "utf8"));
    return rows.map((row) => ({
      id: row.id,
      action: normalizeAction(row.action) || (row.status === "auto" ? "placeholder" : ""),
      status: row.status,
      url: row.url,
      source: row.source,
      suggested: row.suggested,
    }));
  }
  const decisions = JSON.parse(await readFile(decisionsPath, "utf8"));
  return (decisions.spots ?? []).map((row) => ({
    id: row.id,
    action: normalizeAction(row.action),
    status: row.status,
    url: row.url,
    source: row.source,
    suggested: row.suggested,
  }));
}

async function main() {
  const args = parseArgs(process.argv);
  if (args.help) {
    console.log(
      "Usage: node scripts/apply-spot-image-reviews.mjs [--auto-only] [--dry] [--csv path]",
    );
    return;
  }

  const rows = await loadDecisions(args);
  let work = rows.filter((row) => row.action === "placeholder" || row.action === "keep");
  if (args.autoOnly) {
    work = work.filter(
      (row) => row.action === "placeholder" && (row.status === "auto" || row.suggested === "placeholder"),
    );
  }
  if (work.length === 0) {
    console.log("Nothing to apply (no keep|placeholder actions).");
    return;
  }

  let imagesSrc = await readFile(imagesTsPath, "utf8");
  const placeholder = parsePlaceholder(imagesSrc);
  let generated = JSON.parse(await readFile(generatedPath, "utf8"));
  const placeholderIds = [];
  const kept = [];
  const errors = [];

  for (const row of work) {
    try {
      if (row.action === "placeholder") {
        placeholderIds.push(row.id);
        if (generated[row.id]) {
          generated = updateGeneratedEntry(generated, row.id, null);
        }
        continue;
      }
      // keep
      let url = row.url;
      if (!url) {
        const overrides = parseManualOverrides(imagesSrc);
        url = overrides[row.id] ?? generated[row.id]?.url;
      }
      if (!url || url === placeholder) {
        kept.push({ id: row.id, note: "already placeholder / missing url" });
        continue;
      }
      if (url.startsWith("/images/spots/")) {
        if (needsSeoRename(url, row.id)) {
          const nextUrl = args.dry ? `/images/spots/${row.id}.jpg` : await renameLocalHero(repo, url, row.id);
          generated = updateGeneratedEntry(generated, row.id, {
            url: nextUrl,
            source: generated[row.id]?.source || "local",
            title: generated[row.id]?.title || row.id,
          });
          kept.push({ id: row.id, url: nextUrl, note: "seo-renamed" });
        } else {
          kept.push({ id: row.id, url, note: "local-ok" });
        }
      } else if (/^https?:\/\//i.test(url)) {
        if (args.dry) {
          kept.push({ id: row.id, url: `/images/spots/${row.id}.jpg`, note: "would-download" });
        } else {
          const localUrl = await downloadRemoteToPublic(repo, url, row.id, { cacheDir });
          generated = updateGeneratedEntry(generated, row.id, {
            url: localUrl,
            source: "wikimedia-local",
            title: generated[row.id]?.title || row.id,
            license: generated[row.id]?.license ?? null,
            remoteUrl: url,
          });
          kept.push({ id: row.id, url: localUrl, note: "downloaded" });
        }
      } else {
        kept.push({ id: row.id, note: `skip unsupported url ${url}` });
      }
    } catch (err) {
      errors.push({ id: row.id, error: err?.message || String(err) });
    }
  }

  if (placeholderIds.length) {
    const patched = upsertPlaceholderOverrides(imagesSrc, placeholderIds, placeholder);
    imagesSrc = patched.source;
  }

  if (!args.dry) {
    const ordered = {};
    for (const key of Object.keys(generated).sort()) ordered[key] = generated[key];
    await writeFile(generatedPath, `${JSON.stringify(ordered, null, 2)}\n`);
    if (placeholderIds.length) {
      await writeFile(imagesTsPath, imagesSrc);
    }
    await mkdir(outDir, { recursive: true });
    await writeFile(
      resolve(outDir, "spot-image-apply-report.json"),
      `${JSON.stringify(
        {
          generatedAt: new Date().toISOString(),
          placeholders: placeholderIds,
          kept,
          errors,
        },
        null,
        2,
      )}\n`,
    );
  }

  console.log(
    `${args.dry ? "Dry run — would apply" : "Applied"}: placeholder ${placeholderIds.length}, keep ${kept.length}, errors ${errors.length}`,
  );
  if (placeholderIds.length) {
    console.log(`Placeholders: ${placeholderIds.slice(0, 40).join(", ")}${placeholderIds.length > 40 ? "…" : ""}`);
  }
  for (const err of errors.slice(0, 20)) {
    console.error(`  ERROR ${err.id}: ${err.error}`);
  }
}

if (invokedDirectly()) {
  main().catch((err) => {
    console.error(err?.message || err);
    process.exit(1);
  });
}
