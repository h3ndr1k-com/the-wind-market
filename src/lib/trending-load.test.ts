import { describe, expect, it } from "vitest";
import { TRENDING_HOLD_MS } from "./trending-window";
import { isTrendingScanFresh } from "./trending-load";

describe("isTrendingScanFresh", () => {
  const t0 = Date.parse("2026-09-10T12:00:00Z");

  it("holds for three days", () => {
    expect(isTrendingScanFresh(t0, t0 + TRENDING_HOLD_MS - 1)).toBe(true);
    expect(isTrendingScanFresh(t0, t0 + TRENDING_HOLD_MS)).toBe(false);
  });
});
