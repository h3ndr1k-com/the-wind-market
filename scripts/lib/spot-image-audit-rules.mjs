/**
 * Pure flagging rules for scripts/audit-spot-images.mjs.
 *
 * License checks use the same allowlist as scripts/fetch-spot-images.mjs
 * (this module is the source of truth; the fetch script imports it).
 * Missing metadata is a different reason from a license string that is
 * present and known-bad.
 */

export const ALLOWED_LICENSE =
  /^(cc0|cc[-\s]?by(?!.*n[cd])|public domain|pd[-_\s]|cc-zero)/i;

/** CC0 / Public Domain / CC BY / CC BY-SA. Rejects NC, ND, and fair use. */
export function isAllowedLicense(shortName) {
  if (!shortName) return false;
  const s = String(shortName).trim();
  if (/\bn[cd]\b|noncommercial|no deriv/i.test(s)) return false;
  if (/fair use/i.test(s)) return false;
  return ALLOWED_LICENSE.test(s);
}

/**
 * Hero quality bar. Ideal publish target is ~1600×900 JPEG/WebP at ~150–400 KB.
 * Failures under these floors go to auto-placeholder (narrow / tiny-file).
 */
export const THRESHOLDS = {
  minWidth: 1200,
  minBytes: 80_000,
  /** Spot cards use 16:9. The page hero is a wider full-bleed crop. */
  heroAspect: 16 / 9,
  /** Outside this band the crop fights the hero frame (portrait or banner). */
  minAspect: 0.9,
  maxAspect: 3.2,
  /** Documented ideal publish size (not a hard fail by itself). */
  idealWidth: 1600,
  idealHeight: 900,
  idealBytesMin: 150_000,
  idealBytesMax: 400_000,
  minWordConfidence: 65,
  highTextWords: 12,
  highTextArea: 0.045,
  /** A short caption that still covers a meaningful slice of the frame. */
  posterWords: 5,
  posterArea: 0.03,
  watermarkBoxArea: 0.08,
  watermarkEdge: 0.15,
};

export const REASON_LEGEND = {
  "missing-license":
    "No license metadata on file. Not a confirmed violation.",
  "disallowed-license":
    "License string is present and outside CC0 / Public Domain / CC BY / CC BY-SA.",
  narrow: "Width under 1200px (ideal hero ~1600×900).",
  "tiny-file": "File smaller than 80KB (ideal ~150–400KB at 1600×900).",
  "aspect-far": "Aspect ratio outside 0.90–3.20, far from the 16:9 hero frame.",
  "high-text-density": "OCR found a lot of text or a large text block.",
  "watermark-like":
    "OCR found a stock-watermark token, a corner overlay, a lone all-caps title, or one word covering much of the frame.",
  "unsafe-subject":
    "Vision (or title safety) flagged kids, nudity, medical, or other unsafe content.",
  "low-quality": "Vision scored quality below the hero bar (soft fail → review).",
  "wrong-subject":
    "Vision: random rider/selfie/GoPro or weak place fit (soft fail → review).",
  "stock-likely": "Vision or OCR suggests a stock overlay / commercial stock brand.",
  placeholder: "Spot resolves to the Unsplash placeholder (no catalog hero).",
  "missing-file": "Resolved local path does not exist.",
  unreadable: "Image could not be downloaded or decoded.",
};

const REASON_WEIGHT = {
  "disallowed-license": 100,
  "unsafe-subject": 95,
  "stock-likely": 55,
  "watermark-like": 50,
  "high-text-density": 40,
  "wrong-subject": 35,
  "low-quality": 30,
  "missing-file": 30,
  unreadable: 25,
  narrow: 18,
  "tiny-file": 16,
  "aspect-far": 8,
  "missing-license": 2,
  placeholder: 1,
};

/** Hard fails → auto placeholder (no manual wait). */
export const AUTO_PLACEHOLDER_REASONS = new Set([
  "unsafe-subject",
  "disallowed-license",
  "watermark-like",
  "stock-likely",
  "tiny-file",
  "narrow",
]);

/** Soft fails → manual keep|placeholder queue. */
export const REVIEW_QUEUE_REASONS = new Set([
  "low-quality",
  "wrong-subject",
  "missing-license",
  "aspect-far",
  "high-text-density",
]);

const WATERMARK_RX =
  /\b(shutterstock|getty(?:images)?|istock|alamy|dreamstime|123rf|adobe\s*stock|watermark|depositphotos|bigstock|pond5|stockphoto|copyright)\b|©|all rights reserved/i;

export function decodeTsString(raw) {
  return JSON.parse(`"${raw}"`);
}

export function parseSpotIds(source) {
  const start = source.indexOf("export const KITE_SPOTS");
  if (start < 0) throw new Error("KITE_SPOTS not found");
  const end = source.indexOf("export const KITE_LOCATIONS", start);
  const body = source.slice(start, end > 0 ? end : undefined);
  const ids = [];
  const re = /\bid:\s*"((?:\\.|[^"\\])*)"/g;
  let match;
  while ((match = re.exec(body)) != null) ids.push(decodeTsString(match[1]));
  return ids;
}

export function parseManualOverrides(source) {
  const start = source.indexOf("const MANUAL_OVERRIDES");
  if (start < 0) throw new Error("MANUAL_OVERRIDES not found");
  const end = source.indexOf(";", start);
  const body = source.slice(start, end > 0 ? end : undefined);
  const overrides = {};
  const re = /"((?:\\.|[^"\\])*)"\s*:\s*"((?:\\.|[^"\\])*)"/g;
  let match;
  while ((match = re.exec(body)) != null) {
    overrides[decodeTsString(match[1])] = decodeTsString(match[2]);
  }
  return overrides;
}

export function parsePlaceholder(source) {
  const match = source.match(/const PLACEHOLDER =\s*"((?:\\.|[^"\\])*)"/);
  if (!match) throw new Error("PLACEHOLDER not found");
  return decodeTsString(match[1]);
}

/**
 * Same lookup order as getSpotImage: manual override, generated URL, placeholder.
 * A local file is used when that resolved URL is a /images/... path.
 */
export function resolveSpotImage(spotId, { overrides, generated, placeholder }) {
  const manual = overrides?.[spotId];
  if (manual) {
    // Manual → Unsplash placeholder counts as placeholder (safety overrides).
    if (placeholder && manual === placeholder) {
      return {
        resolvedFrom: "placeholder",
        source: "placeholder",
        url: placeholder,
        license: null,
        title: null,
      };
    }
    return {
      resolvedFrom: "manual",
      source: "manual",
      url: manual,
      license: null,
      title: null,
    };
  }
  const entry = generated?.[spotId];
  if (entry?.url) {
    return {
      resolvedFrom: "generated",
      source: entry.source || "generated",
      url: entry.url,
      license: entry.license ?? null,
      title: entry.title ?? null,
    };
  }
  return {
    resolvedFrom: "placeholder",
    source: "placeholder",
    url: placeholder,
    license: null,
    title: null,
  };
}

export function licenseFlags({ resolvedFrom, source, license }) {
  if (resolvedFrom === "placeholder") {
    return [
      {
        reason: "placeholder",
        detail: "no catalog hero; resolved to the Unsplash placeholder",
      },
    ];
  }
  const raw = license == null ? "" : String(license).trim();
  if (!raw) {
    const who = source || resolvedFrom || "image";
    return [
      {
        reason: "missing-license",
        detail: `${who} has no license metadata (not a confirmed violation)`,
      },
    ];
  }
  if (!isAllowedLicense(raw)) {
    return [
      {
        reason: "disallowed-license",
        detail: `license "${raw}" is outside CC0 / Public Domain / CC BY / CC BY-SA`,
      },
    ];
  }
  return [];
}

export function qualityFlags({ width, height, bytes }) {
  const flags = [];
  if (Number.isFinite(width) && width > 0 && width < THRESHOLDS.minWidth) {
    flags.push({
      reason: "narrow",
      detail: `width ${Math.round(width)}px is under ${THRESHOLDS.minWidth}px`,
    });
  }
  if (Number.isFinite(bytes) && bytes >= 0 && bytes < THRESHOLDS.minBytes) {
    flags.push({
      reason: "tiny-file",
      detail: `${bytes} bytes is under ${THRESHOLDS.minBytes}`,
    });
  }
  if (
    Number.isFinite(width) &&
    Number.isFinite(height) &&
    width > 0 &&
    height > 0
  ) {
    const aspect = width / height;
    if (aspect < THRESHOLDS.minAspect || aspect > THRESHOLDS.maxAspect) {
      flags.push({
        reason: "aspect-far",
        detail: `aspect ${aspect.toFixed(2)} is outside ${THRESHOLDS.minAspect.toFixed(2)}–${THRESHOLDS.maxAspect.toFixed(2)} (hero frame ${THRESHOLDS.heroAspect.toFixed(2)})`,
      });
    }
  }
  return flags;
}

export function parseTesseractTsv(tsv) {
  const words = [];
  const lines = String(tsv ?? "").split(/\r?\n/);
  for (const line of lines.slice(1)) {
    if (!line.trim()) continue;
    const parts = line.split("\t");
    if (parts.length < 12) continue;
    if (Number(parts[0]) !== 5) continue;
    const text = parts.slice(11).join("\t").trim();
    if (!text) continue;
    const conf = Number(parts[10]);
    if (!Number.isFinite(conf) || conf < 0) continue;
    words.push({
      text,
      conf,
      left: Number(parts[6]) || 0,
      top: Number(parts[7]) || 0,
      width: Number(parts[8]) || 0,
      height: Number(parts[9]) || 0,
    });
  }
  return words;
}

function usableWord(word) {
  const text = String(word?.text ?? "").trim();
  const conf = Number(word?.conf);
  if (!Number.isFinite(conf) || conf < THRESHOLDS.minWordConfidence) return false;
  const letters = text.match(/[A-Za-z]/g);
  if (!letters || letters.length < 3) return false;
  if (letters.length / text.length < 0.6) return false;
  return true;
}

function inEdgeBand(word, imageWidth, imageHeight) {
  const cx = word.left + word.width / 2;
  const cy = word.top + word.height / 2;
  const mx = imageWidth * THRESHOLDS.watermarkEdge;
  const my = imageHeight * THRESHOLDS.watermarkEdge;
  return cx < mx || cx > imageWidth - mx || cy < my || cy > imageHeight - my;
}

export function textFlags({ words, imageWidth, imageHeight }) {
  const confident = (words ?? []).filter(usableWord);
  const area =
    Number.isFinite(imageWidth) && Number.isFinite(imageHeight)
      ? imageWidth * imageHeight
      : 0;
  let textArea = 0;
  let largest = 0;
  for (const word of confident) {
    const box = Math.max(0, word.width) * Math.max(0, word.height);
    textArea += box;
    if (box > largest) largest = box;
  }
  const textAreaRatio = area > 0 ? textArea / area : 0;
  const largestRatio = area > 0 ? largest / area : 0;
  const snippet = confident
    .map((word) => String(word.text).trim())
    .join(" ")
    .replace(/\s+/g, " ")
    .slice(0, 180);
  const flags = [];
  const dense =
    confident.length >= THRESHOLDS.highTextWords ||
    textAreaRatio >= THRESHOLDS.highTextArea ||
    (confident.length >= THRESHOLDS.posterWords &&
      textAreaRatio >= THRESHOLDS.posterArea);
  if (dense) {
    flags.push({
      reason: "high-text-density",
      detail: `${confident.length} words, text area ${(textAreaRatio * 100).toFixed(1)}%`,
    });
  }
  const keyword = WATERMARK_RX.test(snippet);
  const bigOverlay = largestRatio >= THRESHOLDS.watermarkBoxArea;
  const burnedTitle =
    confident.length <= 2 &&
    confident.some((word) => {
      const text = String(word.text).trim();
      return (
        Number(word.conf) >= 85 &&
        /^[A-Z]{8,}$/.test(text) &&
        /[AEIOUY]/.test(text) &&
        !/(.)\1{3,}/.test(text)
      );
    });
  const letters = confident.reduce(
    (sum, word) => sum + String(word.text).replace(/[^A-Za-z]/g, "").length,
    0,
  );
  const avgConf =
    confident.length > 0
      ? confident.reduce((sum, word) => sum + Number(word.conf), 0) / confident.length
      : 0;
  const corner =
    area > 0 &&
    confident.length >= 2 &&
    confident.length <= 6 &&
    letters <= 40 &&
    avgConf >= 75 &&
    confident.every((word) => inEdgeBand(word, imageWidth, imageHeight));
  if (keyword || bigOverlay || corner || burnedTitle) {
    const why = keyword
      ? `overlay text "${snippet}"`
      : bigOverlay
        ? `one word covers ${(largestRatio * 100).toFixed(1)}% of the frame`
        : burnedTitle
          ? `lone title overlay "${snippet}"`
          : "short text parked on the frame edge";
    flags.push({ reason: "watermark-like", detail: why });
  }
  return {
    flags,
    wordCount: confident.length,
    textAreaRatio,
    snippet,
  };
}

export function auditFlags({
  resolvedFrom,
  source,
  license,
  width,
  height,
  bytes,
  words,
  ocrWidth,
  ocrHeight,
  readError,
  readErrorDetail,
}) {
  const flags = [];
  if (readError) {
    flags.push({
      reason: readError,
      detail: readErrorDetail || readError,
    });
  }
  flags.push(...licenseFlags({ resolvedFrom, source, license }));
  const skipPixels = resolvedFrom === "placeholder" || Boolean(readError);
  let text = null;
  if (!skipPixels) {
    flags.push(...qualityFlags({ width, height, bytes }));
    if (words) {
      text = textFlags({
        words,
        imageWidth: ocrWidth || width,
        imageHeight: ocrHeight || height,
      });
      flags.push(...text.flags);
    }
  }
  return { flags: uniqueFlags(flags), text };
}

function uniqueFlags(flags) {
  const seen = new Set();
  const out = [];
  for (const flag of flags) {
    if (seen.has(flag.reason)) continue;
    seen.add(flag.reason);
    out.push(flag);
  }
  out.sort(
    (a, b) =>
      (REASON_WEIGHT[b.reason] ?? 0) - (REASON_WEIGHT[a.reason] ?? 0) ||
      a.reason.localeCompare(b.reason),
  );
  return out;
}

export function flagScore(flags) {
  return (flags ?? []).reduce((sum, flag) => sum + (REASON_WEIGHT[flag.reason] ?? 1), 0);
}

/**
 * Merge vision-model scores into rule flags.
 * Expected vision shape:
 *   { safety, quality1to5, subject, placeFit, watermarkLikely, stockLikely, reasons[] }
 */
export function visionFlags(vision) {
  if (!vision || typeof vision !== "object") return [];
  const flags = [];
  const safety = String(vision.safety ?? "").toLowerCase();
  if (safety && safety !== "ok" && safety !== "safe") {
    flags.push({
      reason: "unsafe-subject",
      detail: `vision safety=${vision.safety}${vision.reasons?.length ? `: ${vision.reasons.join("; ")}` : ""}`,
    });
  }
  const quality = Number(vision.quality1to5);
  if (Number.isFinite(quality) && quality > 0 && quality <= 2) {
    flags.push({
      reason: "low-quality",
      detail: `vision quality ${quality}/5`,
    });
  }
  const placeFit = String(vision.placeFit ?? "").toLowerCase();
  const subject = String(vision.subject ?? "").toLowerCase();
  const wrongSubject =
    placeFit === "poor" ||
    placeFit === "bad" ||
    /selfie|gopro|close-?up|random[- ]rider|wrong/.test(subject);
  if (wrongSubject) {
    flags.push({
      reason: "wrong-subject",
      detail: `vision subject=${vision.subject || "?"} placeFit=${vision.placeFit || "?"}`,
    });
  }
  if (vision.watermarkLikely === true) {
    flags.push({
      reason: "watermark-like",
      detail: "vision watermarkLikely=true",
    });
  }
  if (vision.stockLikely === true) {
    flags.push({
      reason: "stock-likely",
      detail: "vision stockLikely=true",
    });
  }
  return flags;
}

export function mergeVisionIntoFlags(flags, vision) {
  return uniqueFlags([...(flags ?? []), ...visionFlags(vision)]);
}

/**
 * Decide auto-placeholder vs manual review vs keep.
 * @returns {"placeholder"|"review"|"keep"}
 */
export function decideReviewAction(flags) {
  const reasons = new Set((flags ?? []).map((f) => f.reason));
  if ([...AUTO_PLACEHOLDER_REASONS].some((r) => reasons.has(r))) return "placeholder";
  if ([...REVIEW_QUEUE_REASONS].some((r) => reasons.has(r))) return "review";
  return "keep";
}

export function buildAuditReport(records, { generatedAt, ocr }) {
  const spots = records.map((record) => ({
    ...record,
    score: flagScore(record.flags),
  }));
  spots.sort((a, b) => b.score - a.score || a.id.localeCompare(b.id));
  const byReason = {};
  const byResolvedFrom = {};
  const bySource = {};
  let flagged = 0;
  for (const spot of spots) {
    byResolvedFrom[spot.resolvedFrom] = (byResolvedFrom[spot.resolvedFrom] ?? 0) + 1;
    bySource[spot.source] = (bySource[spot.source] ?? 0) + 1;
    if (spot.flags.length > 0) flagged += 1;
    const seen = new Set();
    for (const flag of spot.flags) {
      if (seen.has(flag.reason)) continue;
      seen.add(flag.reason);
      byReason[flag.reason] = (byReason[flag.reason] ?? 0) + 1;
    }
  }
  const sortCounts = (obj) =>
    Object.fromEntries(
      Object.entries(obj).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])),
    );
  return {
    generatedAt,
    ocr: Boolean(ocr),
    thresholds: THRESHOLDS,
    legend: REASON_LEGEND,
    summary: {
      spots: spots.length,
      audited: spots.length,
      flagged,
      clean: spots.length - flagged,
      byReason: sortCounts(byReason),
      byResolvedFrom: sortCounts(byResolvedFrom),
      bySource: sortCounts(bySource),
    },
    spots,
  };
}

export function formatSummary(report, { worst = 20 } = {}) {
  const { summary } = report;
  const lines = [];
  lines.push(
    `Spot image audit — ${summary.audited} spots (OCR ${report.ocr ? "on" : "off"})`,
  );
  lines.push(`Flagged ${summary.flagged}    clean ${summary.clean}`);
  lines.push("");
  lines.push("Counts by reason:");
  const reasons = Object.entries(summary.byReason);
  if (reasons.length === 0) lines.push("  (none)");
  for (const [reason, count] of reasons) {
    const legend = REASON_LEGEND[reason] ?? "";
    lines.push(`  ${String(count).padStart(5)}  ${reason.padEnd(22)} ${legend}`);
  }
  lines.push("");
  lines.push(
    "missing-license means no license metadata (not a confirmed violation). disallowed-license means the license string is present and outside the allowlist.",
  );
  lines.push(
    `Hero target ~${THRESHOLDS.idealWidth}×${THRESHOLDS.idealHeight} at ~${Math.round(THRESHOLDS.idealBytesMin / 1000)}–${Math.round(THRESHOLDS.idealBytesMax / 1000)}KB. Fail floors: width < ${THRESHOLDS.minWidth}px or file < ${THRESHOLDS.minBytes} bytes.`,
  );
  lines.push("");
  lines.push("Worst ids:");
  const top = report.spots.filter((spot) => spot.flags.length > 0).slice(0, worst);
  if (top.length === 0) lines.push("  (none)");
  for (const spot of top) {
    const reasonsForSpot = spot.flags.map((flag) => flag.reason).join(", ");
    lines.push(`  ${spot.id}  ${reasonsForSpot}`);
  }
  return lines.join("\n");
}

export function parseArgs(argv) {
  const args = {
    limit: Infinity,
    ids: null,
    ocr: true,
    concurrency: 4,
    help: false,
  };
  for (let i = 2; i < argv.length; i += 1) {
    const token = argv[i];
    if (token === "--help" || token === "-h") args.help = true;
    else if (token === "--no-ocr") args.ocr = false;
    else if (token === "--limit") args.limit = Number(argv[(i += 1)]);
    else if (token === "--ids") {
      args.ids = new Set(
        String(argv[(i += 1)] ?? "")
          .split(",")
          .map((part) => part.trim())
          .filter(Boolean),
      );
    } else if (token === "--concurrency") args.concurrency = Number(argv[(i += 1)]);
    else throw new Error(`Unknown argument ${token}`);
  }
  if (args.limit !== Infinity && (!Number.isFinite(args.limit) || args.limit < 0)) {
    throw new Error("--limit must be a non-negative number");
  }
  if (!Number.isInteger(args.concurrency) || args.concurrency < 1) {
    throw new Error("--concurrency must be an integer >= 1");
  }
  return args;
}
