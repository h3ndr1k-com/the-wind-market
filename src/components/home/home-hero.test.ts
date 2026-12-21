import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

describe("home hero document heading", () => {
  it("renders the H1 outside the useSearchParams Suspense island", () => {
    const homeClient = readFileSync(
      resolve(__dirname, "../../app/(site)/HomeClient.tsx"),
      "utf8",
    );
    const hero = readFileSync(resolve(__dirname, "./home-hero.tsx"), "utf8");
    const section = readFileSync(
      resolve(__dirname, "./hero-section.tsx"),
      "utf8",
    );

    // Headline is a stable sibling of Suspense — not inside HomeHero — so SSR
    // and hydrated DOM share one discoverable H1 (fixes #134 duplicate / e2e).
    expect(homeClient).toContain("HeroHeadline");
    expect(homeClient).toMatch(
      /<HeroHeadline\s*\/>[\s\S]*<Suspense[\s\S]*HomeHero/,
    );
    expect(hero).not.toContain("suppressPageHeading");
    expect(hero).not.toContain("HeroHeadline");
    expect(section).toContain("export function HeroHeadline");
    expect(section).toMatch(/<h1[\s\S]*best[\s\S]*wind[\s\S]*money/);
  });
});
