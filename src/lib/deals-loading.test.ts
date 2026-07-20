import { describe, expect, it } from "vitest";
import {
  initialDealsLoadProgress,
  shouldBlockInitialDeals,
  type InitialDealsLoadState,
} from "./deals-loading";

const ready = (overrides: Partial<InitialDealsLoadState> = {}): InitialDealsLoadState => ({
  windLoading: false,
  hasOrigin: true,
  targetCards: 5,
  resolvedCards: 5,
  priceBatchSettled: true,
  ...overrides,
});

describe("initial deals loading gate", () => {
  it("waits until all five initial cards have settled fare outcomes", () => {
    expect(shouldBlockInitialDeals(ready({ resolvedCards: 4 }))).toBe(true);
    expect(shouldBlockInitialDeals(ready())).toBe(false);
  });

  it("stays closed during the retry pass even when all keys have values", () => {
    expect(shouldBlockInitialDeals(ready({ priceBatchSettled: false }))).toBe(true);
    expect(initialDealsLoadProgress(ready({ priceBatchSettled: false }))).toBe(0.95);
  });

  it("supports searches with fewer than five results", () => {
    expect(shouldBlockInitialDeals(ready({ targetCards: 3, resolvedCards: 3 }))).toBe(false);
  });

  it("does not wait for fares when no origin or result exists", () => {
    expect(shouldBlockInitialDeals(ready({ hasOrigin: false, resolvedCards: 0 }))).toBe(false);
    expect(shouldBlockInitialDeals(ready({ targetCards: 0, resolvedCards: 0 }))).toBe(false);
  });
});
