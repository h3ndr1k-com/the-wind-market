import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const cardSrc = readFileSync(
  resolve(__dirname, "./destination-card.tsx"),
  "utf8",
);
const cssSrc = readFileSync(
  resolve(__dirname, "../../app/globals.css"),
  "utf8",
);

describe("destination card zone layout", () => {
  it("uses one 3-column subgrid for every breakpoint", () => {
    expect(cardSrc).toContain('data-deal-zones');
    expect(cardSrc).toContain('zone="wind-value"');
    expect(cardSrc).toContain('zone="wind"');
    expect(cardSrc).toContain('zone="flight"');
    expect(cardSrc).not.toContain("flex flex-col gap-2 sm:grid");
    expect(cssSrc).toContain("grid-template-columns: repeat(3, minmax(0, 1fr))");
    expect(cssSrc).toContain("grid-template-rows: subgrid");
  });

  it("scales stars, icons, type and CTAs with one clamp system", () => {
    expect(cssSrc).toContain("--spot-card-icon-size");
    expect(cssSrc).toContain("--spot-cta-height");
    expect(cssSrc).toMatch(/--spot-card-icon-size:\s*clamp\(/);
    expect(cssSrc).toMatch(/--spot-cta-size:\s*clamp\(/);
    expect(cardSrc).toContain('size="fluid"');
    expect(cardSrc).toContain("deal-glyph");
    expect(cardSrc).toContain("deal-zone-cta");
  });

  it("keeps Flight to price, route, dates and stops, and shortens CTAs at 375", () => {
    expect(cardSrc).toContain("formatCardStopsLabel");
    expect(cardSrc).toContain("airportCityLabel(origin)");
    expect(cardSrc).toContain("dateRange");
    expect(cardSrc).not.toContain("Sample price");
    expect(cardSrc).not.toContain("Price checked");
    expect(cardSrc).not.toContain("Round-trip");
    expect(cardSrc).not.toContain("below typical");
    expect(cardSrc).toContain('ctaShort="Spot"');
    expect(cardSrc).toContain('ctaShort="Wind"');
    expect(cardSrc).toContain('ctaShort={origin ? "Flight" : ""}');
    expect(cssSrc).toContain(".deal-zone-cta-short");
    expect(cssSrc).toContain("max-width: 23rem");
    expect(cssSrc).not.toMatch(/\.deal-zone-line\s*\{[^}]*text-overflow:\s*ellipsis/);
    expect(cardSrc).toContain("data-deal-route");
    expect(cssSrc).toMatch(/\.deal-zone-route[\s\S]*flex-wrap:\s*wrap/);
    expect(cssSrc).toMatch(/\.deal-zone-city[\s\S]*overflow-wrap:\s*break-word/);
  });
});
