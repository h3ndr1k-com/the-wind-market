import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

describe("profile banner offset", () => {
  const src = readFileSync(resolve(__dirname, "./globals.css"), "utf8");

  it("adds banner height on #main-content instead of overriding main padding", () => {
    expect(src).toContain("#main-content");
    expect(src).toContain("padding-top: calc(var(--profile-banner-h) + var(--profile-prompt-row-h, 0px))");
    expect(src).toContain("scroll-margin-top: var(--site-header-offset)");
    expect(src).not.toMatch(/html\s*\{[^}]*scroll-padding-top/);
    expect(src).not.toMatch(/html\[data-profile-banner="true"\] main/);
    expect(src).not.toContain("calc(6rem + var(--profile-banner-h))");
  });

  it("clips horizontal overflow without creating a second vertical scroller", () => {
    expect(src).toMatch(/html,\s*body\s*\{[^}]*overflow-x:\s*clip/);
    expect(src).not.toMatch(/html,\s*body\s*\{[^}]*overflow-x:\s*hidden/);
  });
});
