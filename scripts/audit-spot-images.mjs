#!/usr/bin/env node
/**
 * Offline audit of spot hero images. Does not replace, delete, or rewrite
 * heroes, MANUAL_OVERRIDES, or spot-images.generated.json.
 *
 * Walks every KiteSpot.id in getSpotImage order:
 *   1. MANUAL_OVERRIDES in src/lib/spot-images.ts
 *   2. src/lib/spot-images.generated.json URL
 *   3. Unsplash placeholder
 * Local /images/... URLs are read from public/. Remote URLs are downloaded.
 *
 * Flags:
 *   missing-license      notion covers, manual files, and any row with no
 *                        license field. Absent metadata, not a confirmed violation.
 *   disallowed-license   a license string outside the fetch allowlist
 *                        (CC0 / Public Domain / CC BY / CC BY-SA)
 *   narrow               width under 1200px (ideal ~1600×900)
 *   tiny-file            file under 80KB (ideal ~150–400KB)
 *   aspect-far           ratio outside 0.90–3.20 (far from the 16:9 hero frame)
 *   high-text-density    local Tesseract finds a lot of text
 *   watermark-like       stock-watermark tokens, corner overlays, or a huge word
 *
 *   npm run spots:audit
 *   npm run spots:audit -- --limit 20
 *   npm run spots:audit -- --ids cape-hatteras-waves,malindi-kenya
 *   node scripts/audit-spot-images.mjs --no-ocr --limit 10
 *
 * Writes scripts/out/spot-image-audit.json (gitignored).
 */

import { execFile } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { mkdir, readFile, unlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, resolve, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { promisify } from "node:util";
import sharp from "sharp";
import {
  auditFlags,
  buildAuditReport,
  formatSummary,
  parseArgs,
  parseManualOverrides,
  parsePlaceholder,
  parseSpotIds,
  parseTesseractTsv,
  resolveSpotImage,
} from "./lib/spot-image-audit-rules.mjs";

const execFileAsync = promisify(execFile);
const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, "..");
const spotsPath = resolve(repo, "src/lib/spots-data.ts");
const imagesTsPath = resolve(repo, "src/lib/spot-images.ts");
const generatedPath = resolve(repo, "src/lib/spot-images.generated.json");
const outDir = resolve(repo, "scripts/out");
const outPath = resolve(outDir, "spot-image-audit.json");
const cacheDir = resolve(outDir, "cache");

const UA =
  "TheWindMarket/1.0 (https://www.thewindmarket.com; spot hero audit; local OCR)";
const MAX_BYTES = 25 * 1024 * 1024;
const REMOTE_GAP_MS = 400;

function sleep(ms) {
  return new Promise((done) => setTimeout(done, ms));
}

let nextRemoteAt = 0;
async function paceRemote() {
  const now = Date.now();
  const at = Math.max(now, nextRemoteAt);
  nextRemoteAt = at + REMOTE_GAP_MS;
  if (at > now) await sleep(at - now);
}

function localPublicPath(urlPath) {
  if (typeof urlPath !== "string" || !urlPath.startsWith("/") || urlPath.startsWith("//")) {
    return null;
  }
  const root = resolve(repo, "public");
  const full = resolve(root, urlPath.replace(/^\/+/, ""));
  if (full !== root && !full.startsWith(root + sep)) {
    throw new Error(`path escapes public: ${urlPath}`);
  }
  return full;
}

async function loadBytes(url) {
  const local = localPublicPath(url);
  if (local) {
    try {
      return await readFile(local);
    } catch (err) {
      if (err?.code === "ENOENT") {
        const missing = new Error(`missing file ${url}`);
        missing.reason = "missing-file";
        throw missing;
      }
      throw err;
    }
  }
  if (!/^https?:\/\//i.test(url)) {
    throw new Error(`unsupported image url ${url}`);
  }
  const cached = resolve(cacheDir, createHash("sha1").update(url).digest("hex"));
  try {
    return await readFile(cached);
  } catch {
    /* download */
  }
  const buf = await fetchRemote(url);
  await mkdir(cacheDir, { recursive: true });
  await writeFile(cached, buf);
  return buf;
}

async function fetchRemote(url) {
  let lastStatus = 0;
  for (let attempt = 0; attempt < 6; attempt += 1) {
    await paceRemote();
    const res = await fetch(url, {
      headers: { "User-Agent": UA, Accept: "image/*,*/*" },
      redirect: "follow",
      signal: AbortSignal.timeout(45_000),
    });
    if (res.status === 429 || res.status === 503) {
      lastStatus = res.status;
      await res.arrayBuffer().catch(() => {});
      const header = Number(res.headers.get("retry-after"));
      const wait = Number.isFinite(header) && header > 0
        ? Math.min(header * 1000, 20_000)
        : Math.min(20_000, 1200 * 2 ** attempt);
      console.error(`  HTTP ${res.status}, retrying in ${Math.round(wait / 1000)}s`);
      await sleep(wait);
      continue;
    }
    if (!res.ok) {
      await res.arrayBuffer().catch(() => {});
      throw new Error(`HTTP ${res.status} for ${url}`);
    }
    const type = res.headers.get("content-type") || "";
    if (type.includes("text/html")) throw new Error(`HTML response for ${url}`);
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length < 32) throw new Error(`response too small for ${url}`);
    if (buf.length > MAX_BYTES) throw new Error(`image exceeds 25MB (${url})`);
    return buf;
  }
  throw new Error(`HTTP ${lastStatus} for ${url}`);
}

async function measure(buf) {
  const meta = await sharp(buf, { failOn: "none", animated: false }).rotate().metadata();
  if (!meta.width || !meta.height) throw new Error("no dimensions");
  return { width: meta.width, height: meta.height };
}

async function ocrBuffer(buf) {
  const prepared = await sharp(buf, { failOn: "none", animated: false })
    .rotate()
    .resize({ width: 1600, height: 1600, fit: "inside", withoutEnlargement: true })
    .grayscale()
    .jpeg({ quality: 85 })
    .toBuffer({ resolveWithObject: true });
  const tmp = resolve(tmpdir(), `spot-audit-${randomUUID()}.jpg`);
  await writeFile(tmp, prepared.data);
  try {
    const { stdout } = await execFileAsync(
      "tesseract",
      ["--psm", "11", "-l", "eng", tmp, "stdout", "tsv"],
      {
        timeout: 60_000,
        maxBuffer: 8 * 1024 * 1024,
        env: { ...process.env, OMP_THREAD_LIMIT: "1" },
      },
    );
    return {
      words: parseTesseractTsv(stdout),
      ocrWidth: prepared.info.width,
      ocrHeight: prepared.info.height,
    };
  } finally {
    await unlink(tmp).catch(() => {});
  }
}

async function probe(url, { ocr }) {
  const buf = await loadBytes(url);
  const { width, height } = await measure(buf);
  let words = null;
  let ocrWidth = width;
  let ocrHeight = height;
  if (ocr) {
    const text = await ocrBuffer(buf);
    words = text.words;
    ocrWidth = text.ocrWidth;
    ocrHeight = text.ocrHeight;
  }
  return { width, height, bytes: buf.length, words, ocrWidth, ocrHeight };
}

function readErrorFields(err) {
  const reason = err?.reason === "missing-file" ? "missing-file" : "unreadable";
  return { readError: reason, readErrorDetail: err?.message || String(err) };
}

async function mapPool(items, concurrency, fn) {
  const results = new Array(items.length);
  let next = 0;
  async function worker() {
    for (;;) {
      const index = next;
      next += 1;
      if (index >= items.length) return;
      results[index] = await fn(items[index], index);
    }
  }
  const workers = Math.min(concurrency, items.length);
  if (workers > 0) await Promise.all(Array.from({ length: workers }, () => worker()));
  return results;
}

async function assertTesseract() {
  try {
    await execFileAsync("tesseract", ["--version"]);
  } catch {
    throw new Error(
      "tesseract is not installed. Install the tesseract-ocr package, or pass --no-ocr.",
    );
  }
}

function invokedDirectly() {
  const entry = process.argv[1];
  if (!entry) return false;
  return import.meta.url === pathToFileURL(resolve(entry)).href;
}

async function main() {
  const args = parseArgs(process.argv);
  if (args.help) {
    console.log(`Usage: node scripts/audit-spot-images.mjs [--limit N] [--ids a,b] [--concurrency N] [--no-ocr]`);
    return;
  }
  if (args.ocr) await assertTesseract();

  const spotsSrc = await readFile(spotsPath, "utf8");
  const imagesSrc = await readFile(imagesTsPath, "utf8");
  const generated = JSON.parse(await readFile(generatedPath, "utf8"));
  const overrides = parseManualOverrides(imagesSrc);
  const placeholder = parsePlaceholder(imagesSrc);
  let ids = parseSpotIds(spotsSrc);
  const catalogIds = new Set(ids);
  if (args.ids) {
    for (const id of args.ids) {
      if (!catalogIds.has(id)) console.error(`unknown spot id: ${id}`);
    }
    ids = ids.filter((id) => args.ids.has(id));
  }
  ids = ids.slice(0, args.limit);

  const orphanGeneratedIds = Object.keys(generated)
    .filter((id) => !catalogIds.has(id))
    .sort();

  console.error(
    `Auditing ${ids.length} spots` +
      (args.ocr ? " with OCR" : " without OCR") +
      ` (concurrency ${args.concurrency})`,
  );

  const started = Date.now();
  const probed = new Map();
  function probeCached(url) {
    let pending = probed.get(url);
    if (!pending) {
      pending = probe(url, { ocr: args.ocr }).then(
        (value) => ({ ok: true, value }),
        (error) => ({ ok: false, error }),
      );
      probed.set(url, pending);
    }
    return pending;
  }

  let done = 0;
  const records = await mapPool(ids, args.concurrency, async (id) => {
    const resolved = resolveSpotImage(id, { overrides, generated, placeholder });
    let result;
    if (resolved.resolvedFrom === "placeholder") {
      const { flags } = auditFlags({
        resolvedFrom: resolved.resolvedFrom,
        source: resolved.source,
        license: resolved.license,
      });
      result = {
        id,
        ...resolved,
        width: null,
        height: null,
        bytes: null,
        aspect: null,
        flags,
        ocr: null,
      };
    } else {
      const loaded = await probeCached(resolved.url);
      if (!loaded.ok) {
        const errFields = readErrorFields(loaded.error);
        const { flags } = auditFlags({
          resolvedFrom: resolved.resolvedFrom,
          source: resolved.source,
          license: resolved.license,
          ...errFields,
        });
        result = {
          id,
          ...resolved,
          width: null,
          height: null,
          bytes: null,
          aspect: null,
          flags,
          ocr: null,
        };
      } else {
        const image = loaded.value;
        const { flags, text } = auditFlags({
          resolvedFrom: resolved.resolvedFrom,
          source: resolved.source,
          license: resolved.license,
          width: image.width,
          height: image.height,
          bytes: image.bytes,
          words: image.words,
          ocrWidth: image.ocrWidth,
          ocrHeight: image.ocrHeight,
        });
        result = {
          id,
          ...resolved,
          width: image.width,
          height: image.height,
          bytes: image.bytes,
          aspect: Number((image.width / image.height).toFixed(3)),
          flags,
          ocr: text
            ? {
                wordCount: text.wordCount,
                textAreaRatio: Number(text.textAreaRatio.toFixed(4)),
                snippet: text.snippet,
              }
            : null,
        };
      }
    }
    done += 1;
    if (done === ids.length || done % 25 === 0) {
      console.error(`  ${done}/${ids.length}`);
    }
    return result;
  });

  const report = buildAuditReport(records, {
    generatedAt: new Date().toISOString(),
    ocr: args.ocr,
  });
  report.elapsedMs = Date.now() - started;
  report.orphanGeneratedIds = orphanGeneratedIds;

  await mkdir(outDir, { recursive: true });
  await writeFile(outPath, `${JSON.stringify(report, null, 2)}\n`);
  console.log(formatSummary(report));
  console.log("");
  console.log(`Wrote ${outPath}`);
}

if (invokedDirectly()) {
  main().catch((err) => {
    console.error(err?.message || err);
    process.exit(1);
  });
}
