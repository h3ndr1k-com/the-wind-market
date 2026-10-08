import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

describe("home hero SSR heading", () => {
  const src = readFileSync(resolve(__dirname, "./home-hero.tsx"), "utf8");

  it("puts the document H1 in the Suspense fallback (server HTML), not the hydrated hero", () => {
    const heroBlock = src.match(/export function HomeHero[\s\S]*?^}/m)?.[0] ?? "";
    const fallbackBlock =
      src.match(/export function HomeHeroFallback[\s\S]*?^}/m)?.[0] ?? "";
    expect(heroBlock).toContain("suppressPageHeading");
    expect(fallbackBlock).not.toContain("suppressPageHeading");
  });
});
