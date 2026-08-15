import { describe, expect, it } from "vitest";
import { selectFixedDeals } from "./deal-cache-selection";

describe("selectFixedDeals", () => {
  it("keeps wind rank and does not promote cache hits over stronger misses", () => {
    const candidates = Array.from({ length: 30 }, (_, index) => ({
      id: index + 1,
      cached: [1, 2, 4, 6, 7, 8, 12, 14, 17, 20, 22, 25].includes(index + 1),
    }));
    const selected = selectFixedDeals(candidates, 10);
    expect(selected).toHaveLength(10);
    expect(selected.map((item) => item.id)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    expect(selected.some((item) => !item.cached)).toBe(true);
  });

  it("returns the ranked prefix when coverage is thin", () => {
    const candidates = Array.from({ length: 15 }, (_, index) => ({
      id: index + 1,
      cached: index < 7,
    }));
    const selected = selectFixedDeals(candidates, 10);
    expect(selected).toHaveLength(10);
    expect(selected.map((item) => item.id)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  });
});
