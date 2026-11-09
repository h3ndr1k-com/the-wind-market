import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  TRENDING_CARD_MIN_HEIGHT_PX,
  TRENDING_CARD_PHOTO_HEIGHT_PX,
} from "./trending-card-layout";

describe("trending card layout", () => {
  it("gives the photo a larger share of the card than the old 88px band", () => {
    expect(TRENDING_CARD_PHOTO_HEIGHT_PX).toBeGreaterThanOrEqual(140);
    expect(TRENDING_CARD_PHOTO_HEIGHT_PX / TRENDING_CARD_MIN_HEIGHT_PX).toBeGreaterThan(
      0.4,
    );
  });

  it("scales stars and CTAs with card-container clamp instead of wrapping", () => {
    const cssSrc = readFileSync(
      resolve(__dirname, "../../app/globals.css"),
      "utf8",
    );
    expect(cssSrc).toContain(".trending-card");
    expect(cssSrc).toMatch(/\.trending-card[\s\S]*--spot-card-icon-size:\s*clamp\(/);
    expect(cssSrc).toMatch(/\.trending-card[\s\S]*--spot-cta-size:\s*clamp\(/);
    expect(cssSrc).toContain("flex-wrap: nowrap");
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
    expect(src).toContain("No spots at 10 knots or more today.");
  });

  it("keeps a star-only photo overlay", () => {
    expect(src).toContain("StarRating");
    expect(src).not.toMatch(/getSpotIcon|icons = \["air"/);
  });

  it("truncates long country names inside trending-meta", () => {
    expect(src).toMatch(/card\.country[\s\S]{0,80}truncate|truncate[\s\S]{0,80}card\.country/);
    expect(src).toContain("min-w-0 truncate");
  });
});
