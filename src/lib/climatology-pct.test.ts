import { describe, expect, it } from "vitest";
import {
  KITING_DAY_HOURS,
  climatologyKiteableDaysPct,
  climatologyRideablePct,
} from "@/lib/climatology-pct";

describe("climatologyRideablePct", () => {
  it("matches Wind by Month for Isabela / Cayo Santa Lucia January", () => {
    // spots-data.ts kiteableHoursByMonth[0]
    expect(climatologyRideablePct(8.36)).toBe(84);
    expect(climatologyRideablePct(8.34)).toBe(83);
  });

  it("uses a 10-hour kiting day (not the live 8h riding day)", () => {
    expect(KITING_DAY_HOURS).toBe(10);
    expect(climatologyRideablePct(8)).toBe(80);
    expect(climatologyRideablePct(10)).toBe(100);
    expect(climatologyRideablePct(12)).toBe(100);
  });

  it("returns 0 for missing or non-positive hours", () => {
    expect(climatologyRideablePct(0)).toBe(0);
    expect(climatologyRideablePct(-1)).toBe(0);
    expect(climatologyRideablePct(Number.NaN)).toBe(0);
  });
});

describe("climatologyKiteableDaysPct", () => {
  it("maps avg hours/day to estimated % of kiteable days", () => {
    expect(climatologyKiteableDaysPct(2)).toBe(25);
    expect(climatologyKiteableDaysPct(3)).toBe(50);
    expect(climatologyKiteableDaysPct(4)).toBe(70);
    expect(climatologyKiteableDaysPct(5)).toBe(85);
    expect(climatologyKiteableDaysPct(7)).toBe(100);
    expect(climatologyKiteableDaysPct(9.5)).toBe(100);
  });

  it("interpolates between anchors and is monotonic", () => {
    expect(climatologyKiteableDaysPct(4.5)).toBe(78);
    let prev = -1;
    for (let h = 0; h <= 10; h += 0.1) {
      const pct = climatologyKiteableDaysPct(h);
      expect(pct).toBeGreaterThanOrEqual(prev);
      prev = pct;
    }
  });

  it("returns 0 for missing or non-positive hours", () => {
    expect(climatologyKiteableDaysPct(0)).toBe(0);
    expect(climatologyKiteableDaysPct(-1)).toBe(0);
    expect(climatologyKiteableDaysPct(Number.NaN)).toBe(0);
  });
});
