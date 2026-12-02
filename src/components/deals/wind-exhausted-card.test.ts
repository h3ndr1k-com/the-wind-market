import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

describe("WindExhaustedCard", () => {
  const src = readFileSync(resolve(__dirname, "./wind-exhausted-card.tsx"), "utf8");

  it("does not reuse the 404 artwork", () => {
    expect(src).not.toContain("404-no-wind.png");
  });

  it("uses the text-free wind-exhausted illustration", () => {
    expect(src).toContain("/images/wind-exhausted.svg");
  });
});
