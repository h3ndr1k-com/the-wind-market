#!/usr/bin/env node
/**
 * Vision-model scorer for spot heroes.
 *
 * Downloads each resolved hero, downscales a frame, and asks OpenAI or
 * Anthropic for structured safety/quality/subject JSON. Writes
 * scripts/out/spot-image-vision.json for merge into the review queue.
 *
 * Requires OPENAI_API_KEY or ANTHROPIC_API_KEY. Exits with a clear error if
 * neither is set (unless --dry-schema).
 *
 *   node scripts/score-spot-images.mjs --limit 20
 *   node scripts/score-spot-images.mjs --ids sweden-apeldalsviken,aceh
 *   npm run spots:score -- --limit 5
 */

import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, resolve, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import sharp from "sharp";
import {
  parseArgs as parseAuditArgs,
  parseManualOverrides,
  parsePlaceholder,
  parseSpotIds,
  resolveSpotImage,
} from "./lib/spot-image-audit-rules.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, "..");
const spotsPath = resolve(repo, "src/lib/spots-data.ts");
const imagesTsPath = resolve(repo, "src/lib/spot-images.ts");
const generatedPath = resolve(repo, "src/lib/spot-images.generated.json");
const outDir = resolve(repo, "scripts/out");
const outPath = resolve(outDir, "spot-image-vision.json");
const cacheDir = resolve(outDir, "cache");

const UA =
  "TheWindMarket/1.0 (https://www.thewindmarket.com; spot hero vision score)";
const MAX_BYTES = 25 * 1024 * 1024;
const FRAME_MAX = 768;

const SYSTEM_PROMPT = `You score kite/wind-sport destination hero photos for a travel site.
Return ONLY compact JSON with keys:
safety ("ok" or a short fail tag like "unsafe-kids" / "unsafe-medical" / "unsafe-nudity"),
quality1to5 (1-5 integer),
subject (short label: coast|island|lagoon|beach-action|rider-closeup|selfie|branding|other),
placeFit ("good"|"ok"|"poor"),
watermarkLikely (boolean),
stockLikely (boolean),
reasons (string array, max 4 short reasons).

Rubric:
- Prefer island / coastline / lagoon / place identity over random surfer selfie or GoPro close-up.
- Fail kids, nudity, medical/hospital archives.
- Fail obvious stock overlays (Shutterstock, Getty, burned-in school logos).
- quality1to5: 5 sharp well-lit place hero; 1 blurry/tiny/junk.`;

function parseArgs(argv) {
  const drySchema = argv.includes("--dry-schema");
  const filtered = argv.filter((token) => token !== "--dry-schema");
  const base = parseAuditArgs(filtered);
  return { ...base, drySchema };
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
  if (local) return readFile(local);
  if (!/^https?:\/\//i.test(url)) {
    throw new Error(`unsupported image url ${url}`);
  }
  const cached = resolve(cacheDir, createHash("sha1").update(url).digest("hex"));
  try {
    return await readFile(cached);
  } catch {
    /* download */
  }
  const res = await fetch(url, {
    headers: { "User-Agent": UA, Accept: "image/*,*/*" },
    redirect: "follow",
    signal: AbortSignal.timeout(45_000),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.length > MAX_BYTES) throw new Error(`image exceeds 25MB (${url})`);
  await mkdir(cacheDir, { recursive: true });
  await writeFile(cached, buf);
  return buf;
}

async function downscaleFrame(buf) {
  return sharp(buf, { failOn: "none", animated: false })
    .rotate()
    .resize({ width: FRAME_MAX, height: FRAME_MAX, fit: "inside", withoutEnlargement: true })
    .jpeg({ quality: 72 })
    .toBuffer();
}

function extractJson(text) {
  const raw = String(text ?? "").trim();
  const fenced = raw.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const body = fenced ? fenced[1].trim() : raw;
  const start = body.indexOf("{");
  const end = body.lastIndexOf("}");
  if (start < 0 || end < start) throw new Error("no JSON object in model response");
  return JSON.parse(body.slice(start, end + 1));
}

function normalizeVision(parsed) {
  return {
    safety: String(parsed.safety ?? "ok"),
    quality1to5: Number(parsed.quality1to5) || 0,
    subject: String(parsed.subject ?? ""),
    placeFit: String(parsed.placeFit ?? ""),
    watermarkLikely: Boolean(parsed.watermarkLikely),
    stockLikely: Boolean(parsed.stockLikely),
    reasons: Array.isArray(parsed.reasons)
      ? parsed.reasons.map((r) => String(r)).slice(0, 6)
      : [],
  };
}

async function scoreWithOpenAI(jpegBuf, spot) {
  const key = process.env.OPENAI_API_KEY;
  const b64 = jpegBuf.toString("base64");
  const res = await fetch("https://api.openai.com/v1/chat/completions", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${key}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model: process.env.OPENAI_VISION_MODEL || "gpt-4o-mini",
      temperature: 0,
      response_format: { type: "json_object" },
      messages: [
        { role: "system", content: SYSTEM_PROMPT },
        {
          role: "user",
          content: [
            {
              type: "text",
              text: `Spot id=${spot.id} name=${spot.name || spot.id}. Score this hero frame.`,
            },
            {
              type: "image_url",
              image_url: { url: `data:image/jpeg;base64,${b64}` },
            },
          ],
        },
      ],
    }),
    signal: AbortSignal.timeout(90_000),
  });
  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    throw new Error(`OpenAI HTTP ${res.status}: ${errText.slice(0, 400)}`);
  }
  const json = await res.json();
  const text = json.choices?.[0]?.message?.content ?? "";
  return normalizeVision(extractJson(text));
}

async function scoreWithAnthropic(jpegBuf, spot) {
  const key = process.env.ANTHROPIC_API_KEY;
  const Anthropic = (await import("@anthropic-ai/sdk")).default;
  const client = new Anthropic({ apiKey: key });
  const b64 = jpegBuf.toString("base64");
  const msg = await client.messages.create({
    model: process.env.ANTHROPIC_VISION_MODEL || "claude-haiku-4-5-20251001",
    max_tokens: 500,
    temperature: 0,
    system: SYSTEM_PROMPT,
    messages: [
      {
        role: "user",
        content: [
          {
            type: "image",
            source: { type: "base64", media_type: "image/jpeg", data: b64 },
          },
          {
            type: "text",
            text: `Spot id=${spot.id} name=${spot.name || spot.id}. Score this hero frame. JSON only.`,
          },
        ],
      },
    ],
  });
  const text = (msg.content || [])
    .filter((block) => block.type === "text")
    .map((block) => block.text)
    .join("\n");
  return normalizeVision(extractJson(text));
}

function pickProvider() {
  if (process.env.OPENAI_API_KEY) return "openai";
  if (process.env.ANTHROPIC_API_KEY) return "anthropic";
  return null;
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
  const workers = Math.min(concurrency, Math.max(1, items.length));
  if (items.length > 0) await Promise.all(Array.from({ length: workers }, () => worker()));
  return results;
}

function invokedDirectly() {
  const entry = process.argv[1];
  if (!entry) return false;
  return import.meta.url === pathToFileURL(resolve(entry)).href;
}

async function main() {
  const args = parseArgs(process.argv);
  if (args.help) {
    console.log(
      "Usage: node scripts/score-spot-images.mjs [--limit N] [--ids a,b] [--concurrency N] [--dry-schema]",
    );
    return;
  }

  if (args.drySchema) {
    console.log(
      JSON.stringify(
        {
          safety: "ok",
          quality1to5: 4,
          subject: "coast",
          placeFit: "good",
          watermarkLikely: false,
          stockLikely: false,
          reasons: [],
        },
        null,
        2,
      ),
    );
    return;
  }

  const provider = pickProvider();
  if (!provider) {
    console.error(
      "Missing OPENAI_API_KEY or ANTHROPIC_API_KEY. Set one to run vision scoring, or pass --dry-schema.",
    );
    process.exit(2);
  }

  const spotsSrc = await readFile(spotsPath, "utf8");
  const imagesSrc = await readFile(imagesTsPath, "utf8");
  const generated = JSON.parse(await readFile(generatedPath, "utf8"));
  const overrides = parseManualOverrides(imagesSrc);
  const placeholder = parsePlaceholder(imagesSrc);
  let ids = parseSpotIds(spotsSrc);
  if (args.ids) ids = ids.filter((id) => args.ids.has(id));
  ids = ids.slice(0, args.limit);

  console.error(`Vision-scoring ${ids.length} spots via ${provider} (concurrency ${args.concurrency})`);

  let done = 0;
  const spots = await mapPool(ids, args.concurrency, async (id) => {
    const resolved = resolveSpotImage(id, { overrides, generated, placeholder });
    const row = {
      id,
      url: resolved.url,
      resolvedFrom: resolved.resolvedFrom,
      source: resolved.source,
      provider,
      vision: null,
      error: null,
    };
    if (resolved.resolvedFrom === "placeholder") {
      row.vision = {
        safety: "ok",
        quality1to5: 3,
        subject: "placeholder",
        placeFit: "ok",
        watermarkLikely: false,
        stockLikely: false,
        reasons: ["already placeholder"],
      };
    } else {
      try {
        const buf = await loadBytes(resolved.url);
        const frame = await downscaleFrame(buf);
        row.vision =
          provider === "openai"
            ? await scoreWithOpenAI(frame, { id })
            : await scoreWithAnthropic(frame, { id });
      } catch (err) {
        row.error = err?.message || String(err);
      }
    }
    done += 1;
    if (done === ids.length || done % 10 === 0) {
      console.error(`  ${done}/${ids.length}`);
    }
    return row;
  });

  const report = {
    generatedAt: new Date().toISOString(),
    provider,
    spots,
  };
  await mkdir(outDir, { recursive: true });
  await writeFile(outPath, `${JSON.stringify(report, null, 2)}\n`);
  const failed = spots.filter((s) => s.error).length;
  console.log(`Wrote ${outPath} (${spots.length} spots, ${failed} errors)`);
}

if (invokedDirectly()) {
  main().catch((err) => {
    console.error(err?.message || err);
    process.exit(1);
  });
}
