import { describe, it, expect } from "vitest";
import {
  COLD_PRICE_WAVE,
  coldPriceLimit,
  shouldAdvanceColdWave,
  advanceColdCursor,
  type ColdWaveState,
} from "./cold-pricing";

// Baseline: a settled first wave in fixed mode with plenty of destinations.
// Individual tests override just the fields they exercise.
const base = (over: Partial<ColdWaveState> = {}): ColdWaveState => ({
  isFlexMode: false,
  coldPricedCount: COLD_PRICE_WAVE, // 3
  visibleCount: 10,
  destinationCount: 30,
  priceRoutesLen: COLD_PRICE_WAVE, // routes caught up to the cursor
  pricesSettled: true,
  allKeysDone: true,
  ...over,
});

describe("coldPriceLimit", () => {
  it("flex mode also prioritizes the first wave", () => {
    expect(coldPriceLimit(true, 20, 3)).toBe(3);
  });
  it("fixed mode caps at the wave cursor", () => {
    expect(coldPriceLimit(false, 20, 3)).toBe(3);
  });
  it("fixed mode never exceeds visibleCount", () => {
    expect(coldPriceLimit(false, 2, 3)).toBe(2);
  });
});

describe("advanceColdCursor", () => {
  it("adds one wave", () => {
    expect(advanceColdCursor(3, 20)).toBe(6);
  });
  it("caps at visibleCount (partial final wave)", () => {
    expect(advanceColdCursor(9, 10)).toBe(10);
  });
});

describe("shouldAdvanceColdWave", () => {
  it("advances once the first wave settled and routes caught up", () => {
    expect(shouldAdvanceColdWave(base())).toBe(true);
  });

  it("terminates at visibleCount (cursor already at the end)", () => {
    expect(
      shouldAdvanceColdWave(base({ coldPricedCount: 10, visibleCount: 10 })),
    ).toBe(false);
  });

  it("flex mode advances through the same progressive queue", () => {
    expect(shouldAdvanceColdWave(base({ isFlexMode: true }))).toBe(true);
  });

  it("Load More catch-up guard: does NOT advance while routes lag the cursor", () => {
    // visibleCount jumped 10→20 (Load More). Cursor is 16 but priceRoutes only
    // holds the previous 10 — advancing now would skip a wave (16→20) at once.
    expect(
      shouldAdvanceColdWave(
        base({ coldPricedCount: 16, visibleCount: 20, priceRoutesLen: 10 }),
      ),
    ).toBe(false);
    // Once routes catch up to the cursor (16), advancing is allowed.
    expect(
      shouldAdvanceColdWave(
        base({ coldPricedCount: 16, visibleCount: 20, priceRoutesLen: 16 }),
      ),
    ).toBe(true);
  });

  it("waits for the current wave: neither settled nor all-keys-done blocks", () => {
    expect(
      shouldAdvanceColdWave(base({ pricesSettled: false, allKeysDone: false })),
    ).toBe(false);
  });

  it("in-flight churn (B4): allKeysDone advances even when settled stalls false", () => {
    expect(
      shouldAdvanceColdWave(base({ pricesSettled: false, allKeysDone: true })),
    ).toBe(true);
  });

  it("settled advances even when allKeysDone is false", () => {
    expect(
      shouldAdvanceColdWave(base({ pricesSettled: true, allKeysDone: false })),
    ).toBe(true);
  });

  it("fewer destinations than one wave: expected clamps to destinationCount", () => {
    // Only 2 destinations exist; the cursor is 3 but routes cap at 2.
    expect(
      shouldAdvanceColdWave(
        base({ destinationCount: 2, priceRoutesLen: 2, visibleCount: 10 }),
      ),
    ).toBe(true);
    // Routes not yet caught up to the 3 available → wait.
    expect(
      shouldAdvanceColdWave(
        base({ destinationCount: 2, priceRoutesLen: 1, visibleCount: 10 }),
      ),
    ).toBe(false);
  });

  it("no destinations: never advances (expected === 0)", () => {
    expect(
      shouldAdvanceColdWave(base({ destinationCount: 0, priceRoutesLen: 0 })),
    ).toBe(false);
  });

  it("cold start before the first route set is built: does not advance", () => {
    expect(shouldAdvanceColdWave(base({ priceRoutesLen: 0 }))).toBe(false);
  });
});
