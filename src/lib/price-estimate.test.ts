import { describe, expect, it } from "vitest";
import {
  estimateFareForDistanceUsd,
  estimateRouteFareUsd,
  isIslandAirport,
  isSecondaryAirport,
  routeEstimateMultiplier,
  ISLAND_ROUTE_MULTIPLIER,
  SECONDARY_AIRPORT_MULTIPLIER,
  MULTI_STOP_ROUTE_MULTIPLIER,
} from "./price-estimate";

/** Rough CAD display from USD estimate (Frankfurter ≈1.35–1.40). */
const CAD_PER_USD = 1.37;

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
    expect(estimateFareForDistanceUsd(750)).toBe(430);
    expect(estimateFareForDistanceUsd(4500)).toBe(880);
    expect(estimateFareForDistanceUsd(11000)).toBe(1850);
  });

  it("extrapolates past the last anchor", () => {
    // 1850 + 2000*0.16 = 2170
    expect(estimateFareForDistanceUsd(13000)).toBe(2170);
  });
});

describe("routeEstimateMultiplier", () => {
  it("flags Cape Verde SID as an island airport", () => {
    expect(isIslandAirport("SID")).toBe(true);
    expect(routeEstimateMultiplier("YUL", "SID")).toBe(ISLAND_ROUTE_MULTIPLIER);
  });

  it("flags GDN as a secondary airport from a major hub", () => {
    expect(isSecondaryAirport("GDN")).toBe(true);
    expect(routeEstimateMultiplier("YUL", "GDN")).toBe(SECONDARY_AIRPORT_MULTIPLIER);
  });

  it("applies the multi-stop multiplier when typicalStops ≥ 2", () => {
    expect(routeEstimateMultiplier("YUL", "WAW", { typicalStops: 2 })).toBe(
      MULTI_STOP_ROUTE_MULTIPLIER,
    );
  });

  it("does not mark primary hubs as secondary", () => {
    expect(isSecondaryAirport("WAW")).toBe(false);
    expect(routeEstimateMultiplier("YUL", "WAW")).toBe(1);
  });
});

describe("estimateRouteFareUsd", () => {
  it("estimates a known origin → catalog-airport route", () => {
    // MRS (origin table) → TLV (catalog spots / primary hub). ~2,800 km.
    const fare = estimateRouteFareUsd("MRS", "TLV");
    expect(fare).not.toBeNull();
    expect(fare!).toBeGreaterThan(400);
    expect(fare!).toBeLessThan(1100);
  });

  it("returns null for a same-airport route", () => {
    expect(estimateRouteFareUsd("MRS", "MRS")).toBeNull();
  });

  it("returns null for an unknown airport", () => {
    expect(estimateRouteFareUsd("MRS", "QQQ")).toBeNull();
  });

  // Regression: YUL→SID was ~$1,335 CAD on the old curve; real fares ≈ $2,500–2,900 CAD.
  it("YUL→SID island estimate lands near CA$2500–2900", () => {
    const usd = estimateRouteFareUsd("YUL", "SID");
    expect(usd).not.toBeNull();
    const cad = usd! * CAD_PER_USD;
    expect(cad).toBeGreaterThanOrEqual(2400);
    expect(cad).toBeLessThanOrEqual(3000);
  });

  // Regression: YUL→GDN was ~$1,430 CAD; real ≈ $2,100 CAD.
  it("YUL→GDN secondary estimate lands near CA$2100", () => {
    const usd = estimateRouteFareUsd("YUL", "GDN");
    expect(usd).not.toBeNull();
    const cad = usd! * CAD_PER_USD;
    expect(cad).toBeGreaterThanOrEqual(1900);
    expect(cad).toBeLessThanOrEqual(2400);
  });
});
