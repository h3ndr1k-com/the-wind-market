import { describe, expect, it } from "vitest";
import { estimateFareForDistanceUsd, estimateRouteFareUsd } from "./price-estimate";

describe("estimateFareForDistanceUsd", () => {
  it("is monotonically non-decreasing in distance", () => {
    let prev = 0;
    for (let km = 0; km <= 16000; km += 250) {
      const fare = estimateFareForDistanceUsd(km);
      expect(fare).toBeGreaterThanOrEqual(prev);
      prev = fare;
    }
  });

  it("hits the calibration anchors", () => {
    expect(estimateFareForDistanceUsd(750)).toBe(420);
    expect(estimateFareForDistanceUsd(4500)).toBe(810);
    expect(estimateFareForDistanceUsd(11000)).toBe(1720);
  });

  it("extrapolates past the last anchor", () => {
    expect(estimateFareForDistanceUsd(13000)).toBe(2020); // 1721 + 2000*0.15 ≈ 2021 → 2020
  });
});

describe("estimateRouteFareUsd", () => {
  it("estimates a known origin → catalog-airport route", () => {
    // MRS (origin table) → TLV (catalog spots). ~2,800 km great-circle.
    const fare = estimateRouteFareUsd("MRS", "TLV");
    expect(fare).not.toBeNull();
    expect(fare!).toBeGreaterThan(400);
    expect(fare!).toBeLessThan(900);
  });

  it("returns null for a same-airport route", () => {
    expect(estimateRouteFareUsd("MRS", "MRS")).toBeNull();
  });

  it("returns null for an unknown airport", () => {
    expect(estimateRouteFareUsd("MRS", "QQQ")).toBeNull();
  });
});
