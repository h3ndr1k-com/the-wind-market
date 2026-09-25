import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

describe("ad banner strip", () => {
  const src = readFileSync(resolve(__dirname, "./ad-banner.tsx"), "utf8");

  it("reserves aspect-ratio space before the image decodes", () => {
    expect(src).toContain("aspectRatio");
    expect(src).toContain("fill");
    expect(src).not.toContain("h-auto");
  });
});
