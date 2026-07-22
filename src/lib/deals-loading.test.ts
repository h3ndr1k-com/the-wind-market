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
  ...overrides,
});

describe("initial deals loading gate", () => {
  it("waits until all five initial cards have settled fare outcomes", () => {
    expect(shouldBlockInitialDeals(ready({ resolvedCards: 4 }))).toBe(true);
    expect(shouldBlockInitialDeals(ready())).toBe(false);
  });

  it("reveals as soon as the visible cards are priced, without waiting for the rest of the cohort", () => {
    expect(shouldBlockInitialDeals(ready())).toBe(false);
    expect(initialDealsLoadProgress(ready())).toBe(1);
  });

  it("reports partial progress while the visible cards are still resolving", () => {
    expect(initialDealsLoadProgress(ready({ resolvedCards: 0 }))).toBe(0.25);
  });

  it("supports searches with fewer than five results", () => {
    expect(shouldBlockInitialDeals(ready({ targetCards: 3, resolvedCards: 3 }))).toBe(false);
  });

  it("does not wait for fares when no origin or result exists", () => {
    expect(shouldBlockInitialDeals(ready({ hasOrigin: false, resolvedCards: 0 }))).toBe(false);
    expect(shouldBlockInitialDeals(ready({ targetCards: 0, resolvedCards: 0 }))).toBe(false);
  });
});
