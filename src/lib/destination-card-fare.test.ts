import { describe, expect, it } from "vitest";
import { estimateRouteFareUsd } from "@/lib/price-estimate";
import { resolveCardFare, shouldPulseFareChip } from "./destination-card-fare";

describe("destination card fare while batch pending", () => {
  it("shows estimate during inBatch when modeled fare exists", () => {
    const estimate = estimateRouteFareUsd("YUL", "LPA");
    expect(estimate).not.toBeNull();
    const fare = resolveCardFare({ liveAmount: null, estimateUsd: estimate });
    expect(fare).toEqual({ amount: estimate, kind: "estimate" });
    expect(shouldPulseFareChip({ fare, awaitingBatch: true })).toBe(false);
  });

  it("prefers a live quote over the estimate", () => {
    const fare = resolveCardFare({ liveAmount: 412, estimateUsd: 810 });
    expect(fare).toEqual({ amount: 412, kind: "live" });
  });

  it("pulses only when batch pending and estimate is unavailable", () => {
    const fare = resolveCardFare({ liveAmount: null, estimateUsd: null });
    expect(fare).toBeNull();
    expect(shouldPulseFareChip({ fare, awaitingBatch: true })).toBe(true);
    expect(shouldPulseFareChip({ fare, awaitingBatch: false })).toBe(false);
  });

  it("resolves JFK and LGA origin estimates for catalog destinations", () => {
    expect(estimateRouteFareUsd("JFK", "CUN")).not.toBeNull();
    expect(estimateRouteFareUsd("LGA", "AUA")).not.toBeNull();
  });
});
