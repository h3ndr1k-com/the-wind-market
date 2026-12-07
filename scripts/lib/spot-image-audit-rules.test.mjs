import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  ALLOWED_LICENSE,
  THRESHOLDS,
  auditFlags,
  buildAuditReport,
  decideReviewAction,
  isAllowedLicense,
  mergeVisionIntoFlags,
  parseArgs,
  parseManualOverrides,
  parsePlaceholder,
  parseSpotIds,
  parseTesseractTsv,
  qualityFlags,
  resolveSpotImage,
  textFlags,
  visionFlags,
} from "./spot-image-audit-rules.mjs";

const repo = resolve(import.meta.dirname, "../..");

describe("license allowlist", () => {
  it("matches the allowlist the fetch script imports", () => {
    const src = readFileSync(resolve(repo, "scripts/fetch-spot-images.mjs"), "utf8");
    expect(src).toMatch(/isAllowedLicense as licenseOk/);
    expect(src).not.toMatch(/const ALLOWED_LICENSE/);
    expect(ALLOWED_LICENSE.test("CC BY-SA 4.0")).toBe(true);
  });

  it("allows CC0, Public Domain, CC BY, and CC BY-SA only", () => {
    for (const license of [
      "CC0",
      "CC-BY",
      "CC BY",
      "CC BY-SA 4.0",
      "CC BY-SA 3.0 de",
      "CC BY 2.0",
      "Public domain",
      "PD-US",
      "cc-zero",
    ]) {
      expect(isAllowedLicense(license), license).toBe(true);
    }
    for (const license of [
      "",
      null,
      "CC BY-NC 2.0",
      "CC BY-NC-SA 4.0",
      "CC BY-ND 4.0",
      "CC BY-SA-NC",
      "Fair use",
      "Attribution-NonCommercial",
      "unknown",
    ]) {
      expect(isAllowedLicense(license), String(license)).toBe(false);
    }
  });

  it("treats missing metadata as missing-license and a bad string as disallowed", () => {
    const missing = auditFlags({
      resolvedFrom: "generated",
      source: "notion-cover",
      license: null,
      width: 1600,
      height: 900,
      bytes: 80_000,
    });
    expect(missing.flags.map((flag) => flag.reason)).toEqual(["missing-license"]);
    expect(missing.flags[0].detail).toMatch(/not a confirmed violation/);

    const manual = auditFlags({
      resolvedFrom: "manual",
      source: "manual",
      license: null,
      width: 1600,
      height: 900,
      bytes: 80_000,
    });
    expect(manual.flags.map((flag) => flag.reason)).toEqual(["missing-license"]);

    const bad = auditFlags({
      resolvedFrom: "generated",
      source: "wikimedia",
      license: "CC BY-NC 2.0",
      width: 1280,
      height: 720,
      bytes: 80_000,
    });
    expect(bad.flags.map((flag) => flag.reason)).toEqual(["disallowed-license"]);

    const ok = auditFlags({
      resolvedFrom: "generated",
      source: "wikimedia",
      license: "CC BY-SA 4.0",
      width: 1280,
      height: 720,
      bytes: 80_000,
    });
    expect(ok.flags).toEqual([]);

    const wikimediaBlank = auditFlags({
      resolvedFrom: "generated",
      source: "wikimedia",
      license: "  ",
      width: 1280,
      height: 720,
      bytes: 80_000,
    });
    expect(wikimediaBlank.flags.map((flag) => flag.reason)).toEqual(["missing-license"]);
  });
});

describe("dimension rules", () => {
  it("uses hero floors of 1200px width and 80KB, ideal ~1600×900 / 150–400KB", () => {
    expect(THRESHOLDS.minWidth).toBe(1200);
    expect(THRESHOLDS.minBytes).toBe(80_000);
    expect(THRESHOLDS.idealWidth).toBe(1600);
    expect(THRESHOLDS.idealHeight).toBe(900);
    expect(THRESHOLDS.idealBytesMin).toBe(150_000);
    expect(THRESHOLDS.idealBytesMax).toBe(400_000);

    expect(qualityFlags({ width: 1200, height: 675, bytes: 80_000 })).toEqual([]);
    expect(qualityFlags({ width: 1199, height: 675, bytes: 200_000 }).map((f) => f.reason)).toEqual([
      "narrow",
    ]);
    expect(qualityFlags({ width: 1600, height: 900, bytes: 79_999 }).map((f) => f.reason)).toEqual([
      "tiny-file",
    ]);
    expect(qualityFlags({ width: 900, height: 1600, bytes: 200_000 }).map((f) => f.reason)).toEqual([
      "narrow",
      "aspect-far",
    ]);
    expect(qualityFlags({ width: 2000, height: 500, bytes: 200_000 }).map((f) => f.reason)).toEqual([
      "aspect-far",
    ]);
    expect(qualityFlags({ width: 1500, height: 1000, bytes: 200_000 })).toEqual([]);
    expect(qualityFlags({ width: 1600, height: 900, bytes: 200_000 })).toEqual([]);
  });
});

describe("vision merge + review actions", () => {
  it("maps vision JSON into unsafe/low-quality/wrong-subject/stock flags", () => {
    const flags = visionFlags({
      safety: "unsafe-kids",
      quality1to5: 2,
      subject: "random-rider-selfie",
      placeFit: "poor",
      watermarkLikely: false,
      stockLikely: true,
      reasons: ["children in frame"],
    });
    expect(flags.map((f) => f.reason).sort()).toEqual([
      "low-quality",
      "stock-likely",
      "unsafe-subject",
      "wrong-subject",
    ]);
    const merged = mergeVisionIntoFlags([{ reason: "narrow", detail: "w" }], {
      safety: "ok",
      quality1to5: 4,
      subject: "coast",
      placeFit: "good",
      watermarkLikely: true,
      stockLikely: false,
    });
    expect(merged.map((f) => f.reason)).toEqual(["watermark-like", "narrow"]);
  });

  it("auto-placeholders hard fails and queues soft fails", () => {
    expect(decideReviewAction([{ reason: "unsafe-subject", detail: "x" }])).toBe("placeholder");
    expect(decideReviewAction([{ reason: "tiny-file", detail: "x" }])).toBe("placeholder");
    expect(decideReviewAction([{ reason: "stock-likely", detail: "x" }])).toBe("placeholder");
    expect(decideReviewAction([{ reason: "low-quality", detail: "x" }])).toBe("review");
    expect(decideReviewAction([{ reason: "wrong-subject", detail: "x" }])).toBe("review");
    expect(decideReviewAction([{ reason: "missing-license", detail: "x" }])).toBe("review");
    expect(decideReviewAction([])).toBe("keep");
  });
});

describe("text rules", () => {
  it("parses tesseract TSV and ignores low-confidence noise", () => {
    const tsv = [
      "level\tpage_num\tblock_num\tpar_num\tline_num\tword_num\tleft\ttop\twidth\theight\tconf\ttext",
      "5\t1\t1\t1\t1\t1\t10\t10\t40\t12\t40\tgarbage",
      "5\t1\t1\t1\t1\t2\t10\t30\t80\t16\t90\tBEACH",
    ].join("\n");
    const words = parseTesseractTsv(tsv);
    expect(words).toHaveLength(2);
    const text = textFlags({ words, imageWidth: 1000, imageHeight: 600 });
    expect(text.wordCount).toBe(1);
    expect(text.flags).toEqual([]);
  });

  it("flags dense posters, huge overlays, and stock watermarks", () => {
    const poster = [];
    for (let i = 0; i < 6; i += 1) {
      poster.push({ text: "NAVY", conf: 92, left: 20 + i * 30, top: 40, width: 40, height: 50 });
    }
    const posterFlags = textFlags({ words: poster, imageWidth: 825, imageHeight: 322 });
    expect(posterFlags.flags.map((flag) => flag.reason)).toContain("high-text-density");

    const overlay = textFlags({
      words: [{ text: "INDONESIA", conf: 96, left: 2, top: 109, width: 852, height: 331 }],
      imageWidth: 1450,
      imageHeight: 950,
    });
    expect(overlay.flags.map((flag) => flag.reason)).toEqual([
      "high-text-density",
      "watermark-like",
    ]);

    const stock = textFlags({
      words: [{ text: "shutterstock", conf: 88, left: 400, top: 280, width: 120, height: 20 }],
      imageWidth: 1000,
      imageHeight: 600,
    });
    expect(stock.flags.map((flag) => flag.reason)).toEqual(["watermark-like"]);

    const burned = textFlags({
      words: [{ text: "INDONESIA", conf: 96, left: 400, top: 200, width: 180, height: 28 }],
      imageWidth: 1450,
      imageHeight: 950,
    });
    expect(burned.flags.map((flag) => flag.reason)).toEqual(["watermark-like"]);
    expect(burned.flags[0].detail).toMatch(/INDONESIA/);
  });
});

describe("resolution order", () => {
  const placeholder = "https://example.test/placeholder.jpg";
  const generated = {
    "kalpitiya-lagoon": {
      url: "/images/spots/from-catalog.jpg",
      source: "notion-cover",
      title: "kalpitiya",
    },
    "abu-dhabi-yas": {
      url: "https://upload.wikimedia.org/example.jpg",
      source: "wikimedia",
      license: "Public domain",
      title: "File:Example.jpg",
    },
  };
  const overrides = { "kalpitiya-lagoon": "/images/spots/kalpitiya-lagoon.jpg" };

  it("prefers a manual override, then the generated URL, then the placeholder", () => {
    expect(resolveSpotImage("kalpitiya-lagoon", { overrides, generated, placeholder })).toMatchObject({
      resolvedFrom: "manual",
      source: "manual",
      url: "/images/spots/kalpitiya-lagoon.jpg",
      license: null,
    });
    expect(resolveSpotImage("abu-dhabi-yas", { overrides, generated, placeholder })).toMatchObject({
      resolvedFrom: "generated",
      source: "wikimedia",
      license: "Public domain",
    });
    expect(resolveSpotImage("nimpkish-lake-bc", { overrides, generated, placeholder })).toMatchObject({
      resolvedFrom: "placeholder",
      url: placeholder,
    });
    expect(
      resolveSpotImage("sweden-apeldalsviken", {
        overrides: { "sweden-apeldalsviken": placeholder },
        generated,
        placeholder,
      }),
    ).toMatchObject({
      resolvedFrom: "placeholder",
      url: placeholder,
    });
  });

  it("reads live spot ids, including unicode escapes, and the real overrides", () => {
    const spots = readFileSync(resolve(repo, "src/lib/spots-data.ts"), "utf8");
    const images = readFileSync(resolve(repo, "src/lib/spot-images.ts"), "utf8");
    const ids = parseSpotIds(spots);
    const header = spots.match(/Spots:\s*(\d+)/);
    expect(ids).toHaveLength(Number(header[1]));
    expect(new Set(ids).size).toBe(ids.length);
    // The live catalog no longer has an escaped id (alaçati-turkey was merged
    // into alacati), so check escape decoding on a fixture.
    expect(
      parseSpotIds('export const KITE_SPOTS = [\n  {\n    id: "ala\\u00e7ati-x",\n  },\n];'),
    ).toEqual(["alaçati-x"]);
    const overrides = parseManualOverrides(images);
    const placeholder = parsePlaceholder(images);
    expect(placeholder).toMatch(/^https:\/\/images\.unsplash\.com\//);
    expect(overrides).toMatchObject({
      "fisherman-s-hut": "/images/spots/fisherman-s-hut.jpg",
      "kalpitiya-lagoon": "/images/spots/kalpitiya-lagoon.jpg",
      "sweden-apeldalsviken": placeholder,
      aceh: placeholder,
    });
  });
});

describe("report", () => {
  it("sorts worst ids first and counts reasons once per spot", () => {
    const report = buildAuditReport(
      [
        {
          id: "clean",
          resolvedFrom: "generated",
          source: "wikimedia",
          flags: [],
        },
        {
          id: "cover",
          resolvedFrom: "generated",
          source: "notion-cover",
          flags: [{ reason: "missing-license", detail: "no license" }],
        },
        {
          id: "poster",
          resolvedFrom: "generated",
          source: "wikimedia",
          flags: [
            { reason: "high-text-density", detail: "text" },
            { reason: "narrow", detail: "width" },
          ],
        },
      ],
      { generatedAt: "2026-10-01T00:00:00.000Z", ocr: true },
    );
    expect(report.spots.map((spot) => spot.id)).toEqual(["poster", "cover", "clean"]);
    expect(report.summary).toMatchObject({
      audited: 3,
      flagged: 2,
      clean: 1,
      byReason: { "high-text-density": 1, "missing-license": 1, narrow: 1 },
    });
  });

  it("parses sample flags", () => {
    expect(parseArgs(["node", "script", "--limit", "5", "--ids", "a, b"])).toMatchObject({
      limit: 5,
      ocr: true,
    });
    expect([...parseArgs(["node", "script", "--ids", "a, b"]).ids]).toEqual(["a", "b"]);
    expect(parseArgs(["node", "script", "--no-ocr"]).ocr).toBe(false);
    expect(parseArgs(["node", "script"]).limit).toBe(Infinity);
  });
});
