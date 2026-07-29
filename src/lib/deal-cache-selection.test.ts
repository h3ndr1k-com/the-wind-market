import { describe, expect, it } from "vitest";
import { selectFixedDeals } from "./deal-cache-selection";

describe("selectFixedDeals", () => {
  it("returns exactly ten cached candidates from a broader ranked pool", () => {
    const candidates = Array.from({ length: 30 }, (_, index) => ({
      id: index + 1,
      cached: [1, 2, 4, 6, 7, 8, 12, 14, 17, 20, 22, 25].includes(index + 1),
    }));
    const selected = selectFixedDeals(candidates, (item) => item.cached, 10);
    expect(selected).toHaveLength(10);
    expect(selected.every((item) => item.cached)).toBe(true);
    expect(selected.map((item) => item.id)).toEqual([
      1, 2, 4, 6, 7, 8, 12, 14, 17, 20,
    ]);
  });

  it("keeps count stable and only uses unpriced fallbacks when coverage is thin", () => {
    const candidates = Array.from({ length: 15 }, (_, index) => ({
      id: index + 1,
      cached: index < 7,
    }));
    const selected = selectFixedDeals(candidates, (item) => item.cached, 10);
    expect(selected).toHaveLength(10);
    expect(selected.slice(0, 7).every((item) => item.cached)).toBe(true);
    expect(selected.slice(7).every((item) => !item.cached)).toBe(true);
  });
});
