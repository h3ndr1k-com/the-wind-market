import { describe, expect, it } from "vitest";
import { TRENDING_COUNT, TRENDING_HOLD_MS } from "./trending-window";
import { isTrendingScanFresh, TRENDING_PARTIAL_TTL_MS } from "./trending-load";

describe("isTrendingScanFresh", () => {
  const t0 = Date.parse("2026-09-10T12:00:00Z");

  it("holds a full ten-spot scan for three days", () => {
    expect(isTrendingScanFresh(t0, t0 + TRENDING_HOLD_MS - 1)).toBe(true);
    expect(isTrendingScanFresh(t0, t0 + TRENDING_HOLD_MS)).toBe(false);
  });

  it("keeps a short list only briefly", () => {
    expect(TRENDING_PARTIAL_TTL_MS).toBeLessThan(TRENDING_HOLD_MS);
    expect(TRENDING_COUNT).toBe(10);
  });
});
