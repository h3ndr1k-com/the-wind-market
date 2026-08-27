import { describe, expect, it } from "vitest";
import { estimateRouteFareUsd } from "@/lib/price-estimate";

/**
 * Mirrors DestinationCard fare-display policy: while a batch quote is pending,
 * show a labeled estimate when the distance model resolves.
 */
function shouldShowEstimateWhileBatchPending(input: {
  inBatch: boolean;
  hasInjectedPrice: boolean;
  livePrice: unknown;
  estimateUsd: number | null;
}): boolean {
  const hasInjected = input.hasInjectedPrice;
  const awaitingBatch = input.inBatch && !hasInjected;
  const loading = hasInjected
    ? false
    : awaitingBatch
      ? input.estimateUsd == null
      : false;
  if (input.livePrice != null) return false;
  if (input.estimateUsd != null) return true;
  return !loading;
}

describe("destination card fare while batch pending", () => {
  it("shows estimate during inBatch when modeled fare exists", () => {
    const estimate = estimateRouteFareUsd("YUL", "LPA");
    expect(estimate).not.toBeNull();
    expect(
      shouldShowEstimateWhileBatchPending({
        inBatch: true,
        hasInjectedPrice: false,
        livePrice: null,
        estimateUsd: estimate,
      }),
    ).toBe(true);
  });

  it("pulses only when batch pending and estimate is unavailable", () => {
    expect(
      shouldShowEstimateWhileBatchPending({
        inBatch: true,
        hasInjectedPrice: false,
        livePrice: null,
        estimateUsd: null,
      }),
    ).toBe(false);
  });
});
