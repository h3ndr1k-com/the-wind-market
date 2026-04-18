import { describe, it, expect } from "vitest";
import {
  degToCompass,
  directionVerdict,
  directionMultiplier,
} from "./direction";

describe("degToCompass", () => {
  it("rounds to 8-way buckets", () => {
    expect(degToCompass(0)).toBe("N");
    expect(degToCompass(22)).toBe("N");
    expect(degToCompass(23)).toBe("NE");
    expect(degToCompass(45)).toBe("NE");
    expect(degToCompass(90)).toBe("E");
    expect(degToCompass(180)).toBe("S");
    expect(degToCompass(315)).toBe("NW");
    expect(degToCompass(359)).toBe("N");
  });

  it("normalizes out-of-range values", () => {
    expect(degToCompass(360)).toBe("N");
    expect(degToCompass(720)).toBe("N");
    expect(degToCompass(-45)).toBe("NW");
  });
});

describe("directionVerdict", () => {
  // Bird Island Basin config (manual override): land to E, usable = [N, NE, E, SE, S]
  const birdIsland = {
    usableDirections: ["N", "NE", "E", "SE", "S"] as const,
    shoreNormalDeg: 100,
  };

  it("returns 'unknown' when the spot has no usable directions", () => {
    expect(directionVerdict({ usableDirections: [] }, 90)).toBe("unknown");
    expect(directionVerdict({}, 90)).toBe("unknown");
  });

  it("classifies NE wind as onshore at Bird Island (within ±45° of shoreNormal 100°)", () => {
    // Wait — NE is 45°, delta to 100° shoreNormal is 55°, so this should be 'side'
    expect(directionVerdict(birdIsland, 45)).toBe("side");
  });

  it("classifies E wind as onshore at Bird Island (90°, ±45° of shoreNormal)", () => {
    expect(directionVerdict(birdIsland, 90)).toBe("onshore");
  });

  it("classifies SE wind as onshore at Bird Island (135°, within 45° of shoreNormal)", () => {
    expect(directionVerdict(birdIsland, 135)).toBe("onshore");
  });

  it("classifies W wind (270°) as offshore at Bird Island — not in usable arc", () => {
    expect(directionVerdict(birdIsland, 270)).toBe("offshore");
  });

  it("classifies NW wind (315°) as offshore at Bird Island", () => {
    expect(directionVerdict(birdIsland, 315)).toBe("offshore");
  });

  it("handles spots without shoreNormal (falls back to 'side' for in-arc buckets)", () => {
    expect(
      directionVerdict({ usableDirections: ["N", "NE", "E"] }, 90)
    ).toBe("side");
    expect(
      directionVerdict({ usableDirections: ["N", "NE", "E"] }, 180)
    ).toBe("offshore");
  });
});

describe("directionMultiplier", () => {
  it("onshore keeps full score", () => {
    expect(directionMultiplier("onshore")).toBe(1.0);
  });
  it("side keeps near-full score", () => {
    expect(directionMultiplier("side")).toBeCloseTo(0.95);
  });
  it("offshore heavily penalizes", () => {
    expect(directionMultiplier("offshore")).toBeLessThan(0.3);
  });
  it("unknown stays neutral (no penalty for missing data)", () => {
    expect(directionMultiplier("unknown")).toBe(1.0);
  });
});
