import { describe, expect, it } from "vitest";
import {
  initialDealsLoadProgress,
  shouldBlockInitialDeals,
  shouldShowWindExhausted,
  type InitialDealsLoadState,
  type WindExhaustedState,
} from "./deals-loading";

const ready = (overrides: Partial<InitialDealsLoadState> = {}): InitialDealsLoadState => ({
  windLoading: false,
  hasOrigin: true,
  priceCandidatesReady: true,
  ...overrides,
});

const exhausted = (
  overrides: Partial<WindExhaustedState> = {},
): WindExhaustedState => ({
  shown: 4,
  poolSize: 4,
  pageLimit: 10,
  hasMore: false,
  showLoader: false,
  ...overrides,
});

describe("initial deals loading gate", () => {
  it("opens as soon as wind ranking and the fare candidate pool are ready", () => {
    expect(shouldBlockInitialDeals(ready({ priceCandidatesReady: false }))).toBe(true);
    expect(shouldBlockInitialDeals(ready())).toBe(false);
  });

  it("does not wait for any confirmed fare", () => {
    expect(shouldBlockInitialDeals(ready())).toBe(false);
    expect(initialDealsLoadProgress(ready())).toBe(1);
  });

  it("shows candidate preparation as a bounded intermediate step", () => {
    const preparing = ready({ priceCandidatesReady: false });
    expect(shouldBlockInitialDeals(preparing)).toBe(true);
    expect(initialDealsLoadProgress(preparing)).toBe(0.7);
  });

  it("does not wait for a fare candidate pool without an origin", () => {
    expect(
      shouldBlockInitialDeals(
        ready({ hasOrigin: false, priceCandidatesReady: false }),
      ),
    ).toBe(false);
  });
});

describe("shouldShowWindExhausted", () => {
  it("shows when the wind pool is exhausted below the page target", () => {
    expect(shouldShowWindExhausted(exhausted())).toBe(true);
    expect(shouldShowWindExhausted(exhausted({ shown: 8, poolSize: 8 }))).toBe(
      true,
    );
  });

  it("hides when a full page of wind results exists", () => {
    expect(
      shouldShowWindExhausted(exhausted({ shown: 10, poolSize: 10 })),
    ).toBe(false);
    expect(
      shouldShowWindExhausted(exhausted({ shown: 20, poolSize: 20, pageLimit: 20 })),
    ).toBe(false);
  });

  it("hides when fare filtering shortens the list but wind still remains", () => {
    expect(
      shouldShowWindExhausted(exhausted({ shown: 4, poolSize: 8 })),
    ).toBe(false);
  });

  it("hides when the wind pool itself fills a page even if filters shrink display", () => {
    expect(
      shouldShowWindExhausted(
        exhausted({ shown: 4, poolSize: 12, pageLimit: 10 }),
      ),
    ).toBe(false);
  });

  it("hides while loading, when more results exist, or when empty", () => {
    expect(shouldShowWindExhausted(exhausted({ showLoader: true }))).toBe(false);
    expect(shouldShowWindExhausted(exhausted({ hasMore: true }))).toBe(false);
    expect(shouldShowWindExhausted(exhausted({ shown: 0 }))).toBe(false);
  });
});
