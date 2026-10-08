import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

describe("/login metadata", () => {
  const src = readFileSync(resolve(__dirname, "./page.tsx"), "utf8");

  it("marks the sign-in page noindex", () => {
    expect(src).toContain("index: false");
    expect(src).toContain("follow: true");
  });
});
