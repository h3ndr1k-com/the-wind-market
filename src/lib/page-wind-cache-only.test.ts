import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const pages = [
  "src/app/spots/[id]/page.tsx",
  "src/app/locations/[slug]/page.tsx",
];

describe("spot and location pages stay on the saved forecast", () => {
  it.each(pages)("%s does not start a live wind refresh", (rel) => {
    const src = readFileSync(rel, "utf8");
    const at = src.lastIndexOf("fetchCachedWindForecasts(");
    expect(at).toBeGreaterThan(-1);
    expect(src.slice(at, at + 180)).toContain("backgroundRefresh: false");
  });
});
