import { describe, expect, it } from "vitest";
import {
  estimateFareForDistanceUsd,
  estimateRouteFareUsd,
  isPrimaryHub,
  routeEstimateMultiplier,
  PRIMARY_HUB_MULTIPLIER,
  MULTI_STOP_ROUTE_MULTIPLIER,
} from "./price-estimate";

// Every 8th route (of 467 with ≥4 samples) from flight_price_history on
// 2026-11-13: ORIGIN+DEST+median round-trip USD:sample count.
const REAL_ROUTE_MEDIANS = [
  "AMSANF1347:7,AMSCPT953:19,AMSFLN1413:9,AMSLAX845:7,AMSMID1268:5,AMSPUS1264:4,",
  "AMSUSM1158:4,CDGBCN165:51,CDGDBV299:52,CDGGOA296:24,CDGMCO715:12,CDGPDX829:69,",
  "CDGYVR882:6,CPTEZE1236:69,CPTMVD1050:51,CPTPVR1804:87,CPTYYZ1434:4,DUBCTA205:4,",
  "DUBFOR1308:6,DUBLCA247:131,DUBMID1360:5,DUBPUJ859:143,DUBTPA694:14,JFKBOD1003:5,",
  "JFKDBV1627:54,JFKHAV514:9,JFKMCO401:7,JFKPOP564:4,JFKTAB1450:8,JFKYYZ694:18,",
  "LHRCFU247:26,LHRFLL659:9,LHRLAP1750:25,LHRMIA709:4,LHRPUS1193:5,LHRTAB1223:12,",
  "LISBCN126:67,LISCUN735:4,LISGIG1088:5,LISMBA1310:5,LISPDX1034:46,LISSSA990:5,",
  "MIAANF1331:5,MIACUN460:4,MIAGCM361:5,MIALCA1027:101,MIANAT1002:4,MIASSA733:7,",
  "MIAYVR762:6,YULBAH1340:5,YULCAG1368:6,YULCUN530:32,YULFCO755:34,YULGND532:14,",
  "YULLCA850:76,YULMID652:21,YULPMY3666:4,YULSCL710:10,YULSSH1282:4,YULVRA587:31,",
]
  .join("")
  .split(",")
  .filter(Boolean)
  .map((token) => {
    const m = /^([A-Z]{3})([A-Z]{3})(\d+):(\d+)$/.exec(token)!;
    return { origin: m[1]!, dest: m[2]!, medianUsd: Number(m[3]) };
  });

const median = (xs: number[]) =>
  [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)]!;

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
    expect(estimateFareForDistanceUsd(1000)).toBe(340);
    expect(estimateFareForDistanceUsd(4500)).toBe(730);
    expect(estimateFareForDistanceUsd(11500)).toBe(1500);
  });

  it("extrapolates past the last anchor", () => {
    // 1500 + 2000 * 0.04 = 1580
    expect(estimateFareForDistanceUsd(13500)).toBe(1580);
  });
});

describe("routeEstimateMultiplier", () => {
  it("discounts primary international hubs", () => {
    expect(isPrimaryHub("WAW")).toBe(true);
    expect(routeEstimateMultiplier("YUL", "WAW")).toBe(PRIMARY_HUB_MULTIPLIER);
  });

  it("applies no class premium to island or secondary airports", () => {
    expect(routeEstimateMultiplier("YUL", "SID")).toBe(1);
    expect(routeEstimateMultiplier("YUL", "MBJ")).toBe(1);
    expect(routeEstimateMultiplier("YUL", "GDN")).toBe(1);
  });

  it("does not depend on whether the origin is a hub", () => {
    // YUL is a primary hub, YYC is not: the old model priced POP 32% apart.
    expect(routeEstimateMultiplier("YUL", "POP")).toBe(
      routeEstimateMultiplier("YYC", "POP"),
    );
    expect(routeEstimateMultiplier("YUL", "MBJ")).toBe(
      routeEstimateMultiplier("YUL", "POP"),
    );
  });

  it("applies the multi-stop multiplier when typicalStops ≥ 2", () => {
    expect(routeEstimateMultiplier("YUL", "WAW", { typicalStops: 2 })).toBe(
      MULTI_STOP_ROUTE_MULTIPLIER,
    );
  });
});

describe("estimateRouteFareUsd", () => {
  it("estimates a known origin → catalog-airport route", () => {
    // MRS (origin table) → TLV (catalog spots / primary hub). ~2,800 km.
    const fare = estimateRouteFareUsd("MRS", "TLV");
    expect(fare).not.toBeNull();
    expect(fare!).toBeGreaterThan(300);
    expect(fare!).toBeLessThan(700);
  });

  it("returns null for a same-airport route", () => {
    expect(estimateRouteFareUsd("MRS", "MRS")).toBeNull();
  });

  it("returns null for an unknown airport", () => {
    expect(estimateRouteFareUsd("MRS", "QQQ")).toBeNull();
  });

  it("prices one-way below round trip", () => {
    const roundTrip = estimateRouteFareUsd("YUL", "POP")!;
    const oneWay = estimateRouteFareUsd("YUL", "POP", { oneWay: true })!;
    expect(oneWay).toBeLessThan(roundTrip);
    expect(oneWay).toBeGreaterThan(roundTrip / 2);
  });

  // Regression: the previous curve ran a median 61% above these fares and put
  // only 24% of routes within ±30%.
  it("tracks real route medians", () => {
    const ratios = REAL_ROUTE_MEDIANS.flatMap((route) => {
      const estimate = estimateRouteFareUsd(route.origin, route.dest);
      return estimate == null ? [] : [estimate / route.medianUsd];
    });
    expect(ratios.length).toBeGreaterThanOrEqual(50);
    expect(median(ratios)).toBeGreaterThan(0.85);
    expect(median(ratios)).toBeLessThan(1.15);
    const within30 = ratios.filter((r) => r >= 0.7 && r <= 1.3).length / ratios.length;
    expect(within30).toBeGreaterThan(0.55);
  });

  // The Caribbean trio from one origin: real medians were 11 / 49 / 83.
  // The old model put Jamaica at ,210 and the Dominican Republic at ~70.
  it("prices neighbouring Caribbean destinations consistently", () => {
    const mbj = estimateRouteFareUsd("YUL", "MBJ")!;
    const pop = estimateRouteFareUsd("YUL", "POP")!;
    const puj = estimateRouteFareUsd("YUL", "PUJ")!;
    expect(Math.max(mbj, pop, puj) / Math.min(mbj, pop, puj)).toBeLessThan(1.15);
    for (const fare of [mbj, pop, puj]) {
      expect(fare).toBeGreaterThan(450);
      expect(fare).toBeLessThan(800);
    }
  });
});
