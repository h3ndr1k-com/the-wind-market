import { describe, expect, it } from "vitest";
import { estimateKiteableHours, estimateKiteableHours15, fitWeibullK, hours15To12 } from "./kts-to-hours";

describe("hours15To12", () => {
  it("never returns fewer hours than the ≥ 15 kt input", () => {
    for (const h of [0, 0.3, 1, 2.5, 4, 6, 8]) {
      for (const mean of [null, 8, 12, 15, 18]) {
        expect(hours15To12(h, mean, 15, 0)).toBeGreaterThanOrEqual(h);
      }
    }
  });

  it("is monotone in the ≥ 15 kt hours at a fixed mean", () => {
    let prev = 0;
    for (let h = 0; h <= 9; h += 0.5) {
      const v = hours15To12(h, 14, 15, 0);
      expect(v).toBeGreaterThanOrEqual(prev);
      prev = v;
    }
  });

  it("stays inside the 10 h window and daylight", () => {
    expect(hours15To12(9.9, 20, 15, 0)).toBeLessThanOrEqual(10);
    // Sylt in December: under 8 h of daylight.
    expect(hours15To12(6, 17, 54.9, 11)).toBeLessThanOrEqual(8);
  });

  it("0 h ≥ 15 kt with no mean stays 0; with a mean it stays small", () => {
    expect(hours15To12(0, null, 15, 0)).toBe(0);
    expect(hours15To12(0, 14, 15, 0)).toBeLessThan(1);
  });

  it("adds a realistic margin for a trade-wind month", () => {
    // Popoyo-like: mean 15.9 kt, ~6.5 h ≥ 15 kt → roughly 7.5–8.5 h ≥ 12 kt.
    const v = hours15To12(6.54, 15.9, 11.4, 0);
    expect(v).toBeGreaterThan(7);
    expect(v).toBeLessThan(9);
  });
});

describe("fitWeibullK", () => {
  it("recovers a Rayleigh-like shape", () => {
    // Weibull k=2, mean 12 kt → share ≥ 15 kt = exp(-(15/c)^2), c = 12/Γ(1.5).
    const c = 12 / 0.886226925;
    const share = Math.exp(-Math.pow(15 / c, 2));
    expect(fitWeibullK(12, share)).toBeCloseTo(2, 2);
  });
});

describe("estimateKiteableHours", () => {
  it("counts ≥ 12 kt hours, at least the ≥ 15 kt estimate", () => {
    for (const kts of [6, 9, 12, 15, 18]) {
      expect(estimateKiteableHours(kts, 15, 0)).toBeGreaterThanOrEqual(estimateKiteableHours15(kts, 15, 0));
    }
  });
});
