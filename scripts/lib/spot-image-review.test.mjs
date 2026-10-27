import { describe, expect, it } from "vitest";
import {
  buildDecisionRows,
  decisionsToCsv,
  needsSeoRename,
  parseCsv,
  seoLocalPath,
  upsertPlaceholderOverrides,
} from "./spot-image-review.mjs";

describe("spot image review helpers", () => {
  it("auto-placeholders hard fails and leaves soft fails pending", () => {
    const rows = buildDecisionRows(
      [
        {
          id: "unsafe",
          url: "/images/spots/unsafe.jpg",
          source: "wikimedia",
          flags: [{ reason: "narrow", detail: "w" }],
        },
        {
          id: "soft",
          url: "/images/spots/soft.jpg",
          source: "notion-cover",
          flags: [{ reason: "missing-license", detail: "no license" }],
        },
        {
          id: "clean",
          url: "/images/spots/clean.jpg",
          source: "wikimedia",
          flags: [],
        },
      ],
      {
        unsafe: {
          vision: {
            safety: "unsafe-kids",
            quality1to5: 4,
            subject: "coast",
            placeFit: "good",
            watermarkLikely: false,
            stockLikely: false,
            reasons: [],
          },
        },
      },
    );
    expect(rows.find((r) => r.id === "unsafe")).toMatchObject({
      suggested: "placeholder",
      status: "auto",
    });
    expect(rows.find((r) => r.id === "soft")).toMatchObject({
      suggested: "review",
      status: "pending",
    });
    expect(rows.find((r) => r.id === "clean")).toMatchObject({
      suggested: "keep",
      status: "keep",
    });
    expect(decisionsToCsv(rows)).toMatch(/unsafe,placeholder/);
  });

  it("round-trips CSV and SEO paths", () => {
    const csv = decisionsToCsv([
      {
        id: "eilat",
        suggested: "keep",
        action: "keep",
        status: "pending",
        flags: ["wrong-subject"],
        url: "/images/spots/eliat.jpg",
        source: "notion-cover",
        license: "",
        width: 1600,
        height: 900,
        bytes: 200000,
        visionSafety: "ok",
        visionQuality: 3,
        visionSubject: "rider-closeup",
        visionPlaceFit: "poor",
        flagDetails: "vision",
      },
    ]);
    const parsed = parseCsv(csv);
    expect(parsed[0]).toMatchObject({ id: "eilat", action: "keep" });
    expect(needsSeoRename("/images/spots/eliat.jpg", "eilat")).toBe(true);
    expect(needsSeoRename("/images/spots/eilat.jpg", "eilat")).toBe(false);
    expect(seoLocalPath("eilat", ".webp")).toBe("/images/spots/eilat.webp");
  });

  it("upserts placeholder overrides as string literals", () => {
    const src = `const PLACEHOLDER = "https://example.test/p.jpg";\nconst MANUAL_OVERRIDES: Record<string, string> = {\n  "kalpitiya-lagoon": "/images/spots/kalpitiya-lagoon.jpg",\n};\n`;
    const { source, added } = upsertPlaceholderOverrides(
      src,
      ["aceh", "sweden-apeldalsviken"],
      "https://example.test/p.jpg",
    );
    expect(added).toEqual(["aceh", "sweden-apeldalsviken"]);
    expect(source).toContain('"aceh": "https://example.test/p.jpg"');
    expect(source).toContain('"sweden-apeldalsviken": "https://example.test/p.jpg"');
  });
});
