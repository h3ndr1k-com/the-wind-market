import { describe, it, expect } from "vitest";
import { SPORT_CONFIG, minKtsFor, sportConfig } from "./sport-config";

describe("SPORT_CONFIG", () => {
  it("has entries for all three sports", () => {
    expect(SPORT_CONFIG.kite).toBeDefined();
    expect(SPORT_CONFIG.wing).toBeDefined();
    expect(SPORT_CONFIG.windsurf).toBeDefined();
  });

  it("windsurf tolerates stronger wind than kite", () => {
    expect(SPORT_CONFIG.windsurf.highTolerance).toBeGreaterThan(
      SPORT_CONFIG.kite.highTolerance
    );
  });

  it("wing + windsurf have lower minKts than kite (lighter-wind gear)", () => {
    expect(SPORT_CONFIG.wing.minKts).toBeLessThan(SPORT_CONFIG.kite.minKts);
    expect(SPORT_CONFIG.windsurf.minKts).toBeLessThan(SPORT_CONFIG.kite.minKts);
  });

  it("wing gets the planing bonus; kite + windsurf do not", () => {
    expect(SPORT_CONFIG.wing.effectiveBonusKts).toBeGreaterThan(0);
    expect(SPORT_CONFIG.kite.effectiveBonusKts).toBe(0);
    expect(SPORT_CONFIG.windsurf.effectiveBonusKts).toBe(0);
  });

  it("sweet spot is ordered (min < max) for every sport", () => {
    for (const mode of ["kite", "wing", "windsurf"] as const) {
      const [lo, hi] = SPORT_CONFIG[mode].sweetSpot;
      expect(lo).toBeLessThan(hi);
    }
  });
});

describe("sportConfig()", () => {
  it("returns the same object as SPORT_CONFIG[mode]", () => {
    expect(sportConfig("kite")).toBe(SPORT_CONFIG.kite);
    expect(sportConfig("wing")).toBe(SPORT_CONFIG.wing);
    expect(sportConfig("windsurf")).toBe(SPORT_CONFIG.windsurf);
  });
});

describe("minKtsFor()", () => {
  it("matches SPORT_CONFIG[mode].minKts", () => {
    for (const mode of ["kite", "wing", "windsurf"] as const) {
      expect(minKtsFor(mode)).toBe(SPORT_CONFIG[mode].minKts);
    }
  });
});
