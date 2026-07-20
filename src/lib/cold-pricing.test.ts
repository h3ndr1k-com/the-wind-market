import { describe, it, expect } from "vitest";
import {
  COLD_PRICE_WAVE,
  INITIAL_COLD_PRICE_ROUTE_COUNT,
  INITIAL_PRICE_CARD_COUNT,
  shouldAdvanceColdWave,
  advanceColdCursor,
  type ColdWaveState,
} from "./cold-pricing";

// Baseline: a settled first wave in fixed mode with plenty of destinations.
// Individual tests override just the fields they exercise.
const base = (over: Partial<ColdWaveState> = {}): ColdWaveState => ({
  isFlexMode: false,
  coldPricedCount: INITIAL_COLD_PRICE_ROUTE_COUNT,
  visibleCount: 20,
  destinationCount: 30,
  priceRoutesLen: INITIAL_COLD_PRICE_ROUTE_COUNT,
  pricesSettled: true,
  allKeysDone: true,
  ...over,
});

it("prioritizes five cards before the first reveal", () => {
  expect(INITIAL_PRICE_CARD_COUNT).toBe(5);
});

it("prices one primary route for all ten first-page destinations", () => {
  expect(INITIAL_COLD_PRICE_ROUTE_COUNT).toBe(10);
});

describe("advanceColdCursor", () => {
  it("adds one background wave after the initial ten routes", () => {
    expect(advanceColdCursor(INITIAL_COLD_PRICE_ROUTE_COUNT, 20)).toBe(
      INITIAL_COLD_PRICE_ROUTE_COUNT + COLD_PRICE_WAVE,
    );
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
        base({ coldPricedCount: 3, destinationCount: 2, priceRoutesLen: 2, visibleCount: 10 }),
      ),
    ).toBe(true);
    // Routes not yet caught up to the 3 available → wait.
    expect(
      shouldAdvanceColdWave(
        base({ coldPricedCount: 3, destinationCount: 2, priceRoutesLen: 1, visibleCount: 10 }),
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
