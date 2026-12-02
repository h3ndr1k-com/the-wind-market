import { describe, it, expect } from "vitest";
import { bucketize, roseRadiusForKts, ROSE_MAX_KTS, ROSE_RING_KTS } from "./wind-rose";
import type { HourlyWind } from "@/types";

const hour = (kts: number, dir: number, gust: number = kts + 5): HourlyWind => ({
  time: "2027-01-01T12:00",
  windSpeedKts: kts,
  windDirectionDeg: dir,
  gustSpeedKts: gust,
});

describe("wind rose model", () => {
  it("buckets a 40 kn day with a 45 kn gust in the same direction", () => {
    const buckets = bucketize([
      hour(40, 0, 45),
      hour(38, 0, 44),
      // Legacy cached rows can carry no gust at all.
      { time: "2027-01-01T12:00", windSpeedKts: 20, windDirectionDeg: 180 } as HourlyWind,
    ]);
    const north = buckets[0];
    expect(north.total).toBe(2);
    expect(north.maxKts).toBe(40);
    expect(north.maxGustKts).toBe(45);
    const south = buckets[8];
    expect(south.maxKts).toBe(20);
    // No gust supplied → falls back to the sustained speed, never 0.
    expect(south.maxGustKts).toBe(20);
  });

  it("keeps the 50 kt scale so a 45 kn petal is not clamped flat at 40", () => {
    expect(ROSE_MAX_KTS).toBe(50);
    expect(ROSE_RING_KTS.at(-1)).toBe(50);
    const min = 18;
    const max = 130;
    expect(roseRadiusForKts(50, min, max)).toBeCloseTo(max);
    // 40 kt now sits inside the ring instead of on the old outer edge.
    expect(roseRadiusForKts(40, min, max)).toBeLessThan(max);
    expect(roseRadiusForKts(40, min, max)).toBeGreaterThan(
      roseRadiusForKts(30, min, max),
    );
    // Over-scale gusts clamp to the outer ring rather than overflow the chart.
    expect(roseRadiusForKts(80, min, max)).toBeCloseTo(max);
  });

  it("ignores zero-wind hours when computing the dominant direction", () => {
    const buckets = bucketize([hour(0, 90), hour(0, 90), hour(22, 270)]);
    expect(buckets[4].total).toBe(2);
    expect(buckets[12].total).toBe(1);
    expect(buckets[12].maxKts).toBe(22);
  });
});
