import { describe, expect, it } from "vitest";
import {
  initialDealsLoadProgress,
  shouldBlockInitialDeals,
  type InitialDealsLoadState,
} from "./deals-loading";

const ready = (overrides: Partial<InitialDealsLoadState> = {}): InitialDealsLoadState => ({
  windLoading: false,
  hasOrigin: true,
  priceCandidatesReady: true,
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
