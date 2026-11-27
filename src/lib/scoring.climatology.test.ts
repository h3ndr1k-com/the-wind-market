import { describe, expect, it } from "vitest";
import { climatologyMeanKts, climatologyWindValueScore } from "./scoring";
import { KITE_SPOTS } from "./spots-data";
import type { KiteSpot } from "@/types";

function spot(
  kiteableHoursByMonth: number[],
  meanWindKtsByMonth?: number[],
): KiteSpot {
  return {
    id: "t", locationSlug: "t", name: "t", country: "Test",
    lat: 0, lon: 0, conditions: ["flat"], skillLevels: ["intermediate"],
    bestMonths: [], nearestAirport: "AAA",
    kiteableHoursByMonth,
    ...(meanWindKtsByMonth ? { meanWindKtsByMonth } : {}),
  };
}

const twelve = (v: number) => Array.from({ length: 12 }, () => v);

describe("climatologyMeanKts", () => {
  it("prefers the logged monthly mean", () => {
    expect(climatologyMeanKts(spot(twelve(0.4), twelve(13.2)), 0)).toBe(13.2);
  });

  it("infers knots from ≥ 12 kt hours using the converted ERA5 medians", () => {
    // A calm 0.4 h/day month is ~6 kt, not the old 10 + 0.9·h ≈ 10 kt.
    const calm = climatologyMeanKts(spot(twelve(0.4)), 0)!;
    expect(calm).toBeGreaterThanOrEqual(5.5);
    expect(calm).toBeLessThanOrEqual(7);
    expect(climatologyMeanKts(spot(twelve(3.98)), 0)).toBe(11);
    expect(climatologyMeanKts(spot(twelve(7.91)), 0)).toBe(15.3);
  });

  it("returns null without climatology", () => {
    const s = spot(twelve(1));
    delete s.kiteableHoursByMonth;
    expect(climatologyMeanKts(s, 0)).toBeNull();
  });
});

describe("climatologyWindValueScore", () => {
  it("rates a strong trade-wind month (Popoyo January) 4–4.5★", () => {
    const popoyo = KITE_SPOTS.find((s) => s.id === "popoyo")!;
    const score = climatologyWindValueScore(popoyo, 0)!;
    expect(score.stars).toBeGreaterThanOrEqual(4);
    expect(score.stars).toBeLessThanOrEqual(4.5);
  });

  it("rates a calm month (7 kt, 0.4 h/day) at most 2★", () => {
    const score = climatologyWindValueScore(spot(twelve(0.4), twelve(7)), 0)!;
    expect(score.stars).toBeLessThanOrEqual(2);
  });

  it("returns null when the month has no hours", () => {
    const s = spot(twelve(1));
    delete s.kiteableHoursByMonth;
    expect(climatologyWindValueScore(s, 0)).toBeNull();
  });
});
