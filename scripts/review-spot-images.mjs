#!/usr/bin/env node
/**
 * Merge rules audit (+ optional vision scores) into a manual approve queue.
 *
 * Hard fails (unsafe / stock / watermark / tiny / narrow / disallowed-license)
 * are marked action=placeholder (auto). Soft fails go to pending review.
 *
 * Reads:
 *   scripts/out/spot-image-audit.json   (from npm run spots:audit)
 *   scripts/out/spot-image-vision.json  (optional; from npm run spots:score)
 *
 * Writes:
 *   scripts/out/spot-image-decisions.json
 *   scripts/out/spot-image-review.csv
 *   scripts/out/spot-image-review.html
 *
 *   npm run spots:review
 *   node scripts/review-spot-images.mjs --apply-auto
 *
 * --apply-auto also runs the apply script for auto placeholder rows only.
 */

import { spawn } from "node:child_process";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import {
  buildDecisionRows,
  decisionsToCsv,
  decisionsToHtml,
} from "./lib/spot-image-review.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, "..");
const outDir = resolve(repo, "scripts/out");
const auditPath = resolve(outDir, "spot-image-audit.json");
const visionPath = resolve(outDir, "spot-image-vision.json");
const decisionsPath = resolve(outDir, "spot-image-decisions.json");
const csvPath = resolve(outDir, "spot-image-review.csv");
const htmlPath = resolve(outDir, "spot-image-review.html");

function parseArgs(argv) {
  const args = { applyAuto: false, help: false };
  for (let i = 2; i < argv.length; i += 1) {
    const token = argv[i];
    if (token === "--help" || token === "-h") args.help = true;
    else if (token === "--apply-auto") args.applyAuto = true;
    else throw new Error(`Unknown argument ${token}`);
  }
  return args;
}

function invokedDirectly() {
  const entry = process.argv[1];
  if (!entry) return false;
  return import.meta.url === pathToFileURL(resolve(entry)).href;
}

async function loadJson(path, { optional = false } = {}) {
  try {
    return JSON.parse(await readFile(path, "utf8"));
  } catch (err) {
    if (optional && err?.code === "ENOENT") return null;
    throw err;
  }
}

function runApplyAuto() {
  return new Promise((resolvePromise, reject) => {
    const child = spawn(
      process.execPath,
      [resolve(here, "apply-spot-image-reviews.mjs"), "--auto-only"],
      { stdio: "inherit", cwd: repo },
    );
    child.on("exit", (code) => {
      if (code === 0) resolvePromise();
      else reject(new Error(`apply-spot-image-reviews exited ${code}`));
    });
  });
}

async function main() {
  const args = parseArgs(process.argv);
  if (args.help) {
    console.log("Usage: node scripts/review-spot-images.mjs [--apply-auto]");
    return;
  }

  const audit = await loadJson(auditPath);
  if (!audit?.spots) {
    throw new Error(`Missing audit report at ${auditPath}. Run: npm run spots:audit -- --no-ocr`);
  }
  const vision = await loadJson(visionPath, { optional: true });
  const visionById = Object.fromEntries(
    (vision?.spots ?? []).map((row) => [row.id, row]),
  );

  const rows = buildDecisionRows(audit.spots, visionById);
  const auto = rows.filter((r) => r.status === "auto");
  const pending = rows.filter((r) => r.status === "pending");
  const keep = rows.filter((r) => r.status === "keep");

  const decisions = {
    generatedAt: new Date().toISOString(),
    auditGeneratedAt: audit.generatedAt ?? null,
    visionGeneratedAt: vision?.generatedAt ?? null,
    visionProvider: vision?.provider ?? null,
    summary: {
      total: rows.length,
      autoPlaceholder: auto.length,
      pendingReview: pending.length,
      keep: keep.length,
    },
    spots: rows,
  };

  await mkdir(outDir, { recursive: true });
  await writeFile(decisionsPath, `${JSON.stringify(decisions, null, 2)}\n`);
  await writeFile(csvPath, decisionsToCsv(rows));
  await writeFile(
    htmlPath,
    decisionsToHtml(rows, { title: "Spot hero review queue" }),
  );

  console.log(
    `Review queue: ${rows.length} spots — auto placeholder ${auto.length}, pending ${pending.length}, keep ${keep.length}`,
  );
  console.log(`Wrote ${decisionsPath}`);
  console.log(`Wrote ${csvPath}`);
  console.log(`Wrote ${htmlPath}`);
  if (auto.length) {
    console.log("Auto-placeholder sample:");
    for (const row of auto.slice(0, 15)) {
      console.log(`  ${row.id}  ${row.flags.join(", ")}`);
    }
  }

  if (args.applyAuto) {
    if (auto.length === 0) {
      console.log("No auto placeholders to apply.");
      return;
    }
    await runApplyAuto();
  }
}

if (invokedDirectly()) {
  main().catch((err) => {
    console.error(err?.message || err);
    process.exit(1);
  });
}
