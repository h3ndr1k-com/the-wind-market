import { describe, it, expect } from "vitest";
import {
  COLD_PRICE_WAVE,
  INITIAL_COLD_PRICE_ROUTE_COUNT,
  INITIAL_PRICE_CARD_COUNT,
  shouldAdvanceColdWave,
  advanceColdCursor,
  requiredColdSearchCount,
  revealableConfirmedIndexes,
  type ColdWaveState,
} from "./cold-pricing";

// Baseline: a settled first wave in fixed mode with plenty of destinations.
// Individual tests override just the fields they exercise.
const base = (over: Partial<ColdWaveState> = {}): ColdWaveState => ({
  isFlexMode: false,
  coldPricedCount: INITIAL_COLD_PRICE_ROUTE_COUNT,
  searchLimit: 30,
  requiredSearchCount: 30,
  priceRoutesLen: INITIAL_COLD_PRICE_ROUTE_COUNT,
  pricesSettled: true,
  allKeysDone: true,
  ...over,
});

it("prioritizes five cards before the first reveal", () => {
  expect(INITIAL_PRICE_CARD_COUNT).toBe(5);
});

it("starts four primary routes without exceeding the provider burst budget", () => {
  expect(INITIAL_COLD_PRICE_ROUTE_COUNT).toBe(4);
});

describe("advanceColdCursor", () => {
  it("adds one background route after the initial wave", () => {
    expect(advanceColdCursor(INITIAL_COLD_PRICE_ROUTE_COUNT, 20)).toBe(
      INITIAL_COLD_PRICE_ROUTE_COUNT + COLD_PRICE_WAVE,
    );
  });
  it("caps at the candidate search limit", () => {
    expect(advanceColdCursor(9, 10)).toBe(10);
  });
});

describe("shouldAdvanceColdWave", () => {
  it("advances once the first wave settled and routes caught up", () => {
    expect(shouldAdvanceColdWave(base())).toBe(true);
  });

  it("terminates when every gap above the result frontier was searched", () => {
    expect(
      shouldAdvanceColdWave(
        base({ coldPricedCount: 16, requiredSearchCount: 16 }),
      ),
    ).toBe(false);
  });

  it("terminates when every candidate route has been inspected", () => {
    expect(
      shouldAdvanceColdWave(base({ coldPricedCount: 10, searchLimit: 10 })),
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
        base({ coldPricedCount: 16, priceRoutesLen: 10 }),
      ),
    ).toBe(false);
    // Once routes catch up to the cursor (16), advancing is allowed.
    expect(
      shouldAdvanceColdWave(
        base({ coldPricedCount: 16, priceRoutesLen: 16 }),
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

  it("fewer candidates than one wave: expected clamps to the search limit", () => {
    // Only 2 candidate routes exist; the cursor is 3 but routes cap at 2.
    expect(
      shouldAdvanceColdWave(
        base({
          coldPricedCount: 3,
          searchLimit: 2,
          priceRoutesLen: 2,
          requiredSearchCount: 2,
        }),
      ),
    ).toBe(false);
    // Before the cursor reaches the limit, routes still have to catch up.
    expect(
      shouldAdvanceColdWave(
        base({ coldPricedCount: 1, searchLimit: 2, priceRoutesLen: 0 }),
      ),
    ).toBe(false);
  });

  it("no candidates: never advances", () => {
    expect(
      shouldAdvanceColdWave(base({ searchLimit: 0, priceRoutesLen: 0 })),
    ).toBe(false);
  });

  it("cold start before the first route set is built: does not advance", () => {
    expect(shouldAdvanceColdWave(base({ priceRoutesLen: 0 }))).toBe(false);
  });
});

describe("requiredColdSearchCount", () => {
  it("searches the full cohort when fewer than the target have confirmed fares", () => {
    expect(requiredColdSearchCount([true, false, true], 3, 3)).toBe(3);
  });

  it("does not let deeper cached fares skip higher-ranked gaps", () => {
    expect(
      requiredColdSearchCount(
        [true, false, true, true, false, true, true],
        5,
        7,
      ),
    ).toBe(5);
  });

  it("requires no live work when the highest-ranked target is already confirmed", () => {
    expect(requiredColdSearchCount([true, true, true, false], 3, 4)).toBe(0);
  });

  it("clamps empty targets and search limits", () => {
    expect(requiredColdSearchCount([false], 0, 1)).toBe(0);
    expect(requiredColdSearchCount([], 1, 10)).toBe(0);
  });
});

describe("revealableConfirmedIndexes", () => {
  it("hides deep cached fares until higher-ranked gaps have been searched", () => {
    const confirmed = [true, false, true, false, true];
    expect([...revealableConfirmedIndexes(confirmed, 0)]).toEqual([0]);
    expect([...revealableConfirmedIndexes(confirmed, 2)]).toEqual([0, 2]);
    expect([...revealableConfirmedIndexes(confirmed, 4)]).toEqual([0, 2, 4]);
  });

  it("reveals a fully cached leading block immediately", () => {
    expect([...revealableConfirmedIndexes([true, true, false], 0)]).toEqual([0, 1]);
  });
});
