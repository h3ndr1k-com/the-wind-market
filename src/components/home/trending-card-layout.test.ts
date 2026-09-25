import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  TRENDING_CARD_HEIGHT_PX,
  TRENDING_CARD_PHOTO_HEIGHT_PX,
} from "./trending-card-layout";

describe("trending card layout", () => {
  it("gives the photo a larger share of the card than the old 88px band", () => {
    expect(TRENDING_CARD_PHOTO_HEIGHT_PX).toBeGreaterThanOrEqual(140);
    expect(TRENDING_CARD_PHOTO_HEIGHT_PX / TRENDING_CARD_HEIGHT_PX).toBeGreaterThan(
      0.4,
    );
  });
});

describe("trending spots source", () => {
  const src = readFileSync(
    resolve(__dirname, "./trending-spots.tsx"),
    "utf8",
  );

  it("does not wait on a live API or progress bar for the initial row", () => {
    expect(src).not.toContain("ProgressBar");
    expect(src).not.toMatch(/fetch\s*\(\s*[`'"]\/api\/trending/);
    expect(src).not.toContain("useOriginAirport");
    expect(src).not.toContain("Historical avg");
    expect(src).not.toMatch(/Best:/);
    expect(src).toContain("StarRating");
    expect(src).toContain("No spots at 15 knots or more today.");
  });

  it("keeps a compact star overlay (no five-star row, no sport icons)", () => {
    expect(src).toContain("StarRating");
    expect(src).toContain("compact");
    expect(src).not.toMatch(/getSpotIcon|icons = \["air"/);
  });
});
