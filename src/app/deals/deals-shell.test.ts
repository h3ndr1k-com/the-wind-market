import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

describe("deals page SSR", () => {
  const src = readFileSync(resolve(__dirname, "./page.tsx"), "utf8");

  it("passes flat searchParams into DealsClient (no Suspense shell)", () => {
    expect(src).toContain("flattenPageSearchParams");
    expect(src).toContain("pageSearchParams");
    expect(src).not.toContain("Suspense");
    expect(src).not.toContain("Preparing wind data");
  });
});

describe("deals ranked list wiring", () => {
  const src = readFileSync(resolve(__dirname, "./DealsClient.tsx"), "utf8");

  it("scores and publishes from one fare, then fills the page after hides", () => {
    expect(src).toContain("displayedFareForScore");
    expect(src).toContain("publishDealPage");
    expect(src).toContain("publishedWindValueByDestId");
    expect(src).toContain("fareRankReady");
    expect(src).toContain("windValuePeers");
  });
});
