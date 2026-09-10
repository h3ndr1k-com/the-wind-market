import { describe, expect, it } from "vitest";
import {
  KITING_DAY_HOURS,
  kiteableBarHeightPct,
  kiteablePct,
  kiteablePctDenominator,
} from "./wind-profile-chart";

describe("kiteablePctDenominator", () => {
  it("uses the 10-hour kiting window when the series peak is plausible", () => {
    expect(kiteablePctDenominator(9.7)).toBe(KITING_DAY_HOURS);
    expect(kiteablePctDenominator(10)).toBe(KITING_DAY_HOURS);
  });

  it("extends the denominator when legacy data exceeds 10 h/day", () => {
    expect(kiteablePctDenominator(17.08)).toBe(17.08);
  });
});

describe("kiteablePct", () => {
  it("maps plausible hours to a 0–100 scale against the kiting-day window", () => {
    expect(kiteablePct(0, KITING_DAY_HOURS)).toBe(0);
    expect(kiteablePct(5, KITING_DAY_HOURS)).toBe(50);
    expect(kiteablePct(9.02, KITING_DAY_HOURS)).toBe(90);
    expect(kiteablePct(10, KITING_DAY_HOURS)).toBe(100);
  });

  it("avoids flat 100% labels when the series peak exceeds 10 h/day", () => {
    const denom = kiteablePctDenominator(17.08);
    expect(kiteablePct(17.08, denom)).toBe(100);
    expect(kiteablePct(13.32, denom)).toBe(78);
    expect(kiteablePct(11.31, denom)).toBe(66);
  });
});

describe("kiteableBarHeightPct", () => {
  it("uses the same underlying pct as labels", () => {
    const denom = kiteablePctDenominator(13.12);
    const hours = [9.6, 11, 13.12];
    for (const h of hours) {
      const pct = kiteablePct(h, denom);
      expect(kiteableBarHeightPct(h, denom)).toBe(
        pct > 0 ? Math.max(3, pct) : 0,
      );
    }
  });
});
