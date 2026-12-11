import { describe, expect, it } from "vitest";
import {
  initialDealsLoadProgress,
  shouldBlockInitialDeals,
  shouldShowWindExhausted,
  shouldShowWindPriceFallback,
  visiblePricesReady,
  type InitialDealsLoadState,
  type WindExhaustedState,
} from "./deals-loading";

const ready = (overrides: Partial<InitialDealsLoadState> = {}): InitialDealsLoadState => ({
  windLoading: false,
  hasOrigin: true,
  priceCandidatesReady: true,
  visiblePricesSettled: true,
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
  it("blocks until wind ranking and fare candidates are ready, not live prices", () => {
    expect(shouldBlockInitialDeals(ready({ priceCandidatesReady: false }))).toBe(true);
    expect(shouldBlockInitialDeals(ready({ visiblePricesSettled: false }))).toBe(false);
    expect(shouldBlockInitialDeals(ready())).toBe(false);
  });

  it("opens on candidates while prices are still settling", () => {
    const settling = ready({ visiblePricesSettled: false });
    expect(shouldBlockInitialDeals(settling)).toBe(false);
    expect(initialDealsLoadProgress(settling)).toBe(0.9);
  });

  it("shows candidate preparation as a bounded intermediate step", () => {
    const preparing = ready({
      priceCandidatesReady: false,
      visiblePricesSettled: false,
    });
    expect(shouldBlockInitialDeals(preparing)).toBe(true);
    expect(initialDealsLoadProgress(preparing)).toBe(0.7);
  });

  it("does not wait for fare work without an origin", () => {
    expect(
      shouldBlockInitialDeals(
        ready({
          hasOrigin: false,
          priceCandidatesReady: false,
          visiblePricesSettled: false,
        }),
      ),
    ).toBe(false);
    expect(
      initialDealsLoadProgress(
        ready({
          hasOrigin: false,
          priceCandidatesReady: false,
          visiblePricesSettled: false,
        }),
      ),
    ).toBe(1);
  });

  it("reaches full progress after visible prices settle", () => {
    expect(initialDealsLoadProgress(ready())).toBe(1);
  });
});

describe("visiblePricesReady", () => {
  const base = {
    hasOrigin: true,
    fixedSelectionReady: true,
    selectedRouteCount: 10,
    allSelectedHaveFares: false,
    refreshSettled: false,
  };

  it("waits on a cold fixed cohort until live refresh settles", () => {
    expect(visiblePricesReady(base)).toBe(false);
    expect(visiblePricesReady({ ...base, refreshSettled: true })).toBe(true);
  });

  it("reveals immediately when every selected route already has a fare", () => {
    expect(visiblePricesReady({ ...base, allSelectedHaveFares: true })).toBe(true);
  });

  it("is ready when there is nothing to price yet", () => {
    expect(visiblePricesReady({ ...base, hasOrigin: false })).toBe(true);
    expect(visiblePricesReady({ ...base, fixedSelectionReady: false })).toBe(true);
    expect(visiblePricesReady({ ...base, selectedRouteCount: 0 })).toBe(true);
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

describe("shouldShowWindPriceFallback", () => {
  it("shows wind cards only when prices never arrived, not when fares were none", () => {
    const base = {
      hasOrigin: true,
      priceSearchExhausted: true,
      visibleCount: 0,
      filteredCount: 12,
      hiddenNoFareCount: 0,
    };
    expect(shouldShowWindPriceFallback(base)).toBe(true);
    expect(shouldShowWindPriceFallback({ ...base, hiddenNoFareCount: 2 })).toBe(false);
    expect(shouldShowWindPriceFallback({ ...base, visibleCount: 3 })).toBe(false);
    expect(shouldShowWindPriceFallback({ ...base, hasOrigin: false })).toBe(false);
    expect(shouldShowWindPriceFallback({ ...base, priceSearchExhausted: false })).toBe(false);
    expect(shouldShowWindPriceFallback({ ...base, filteredCount: 0 })).toBe(false);
  });
});
