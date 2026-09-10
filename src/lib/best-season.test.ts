import { describe, it, expect } from "vitest";
import { formatBestMonths, getBestSeasonLabel } from "./best-season";

describe("best-season", () => {
  it("formats month ranges compactly", () => {
    expect(formatBestMonths([5, 6, 7, 8, 9])).toBe("May–Sep");
    expect(formatBestMonths([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12])).toBe(
      "Year-round",
    );
  });

  it("prefers climatology-derived months when present", () => {
    const label = getBestSeasonLabel({
      bestMonths: [1, 2, 3],
      kiteableHoursByMonth: [1, 1, 1, 1, 8, 9, 9, 8, 7, 2, 1, 1],
    });
    expect(label).toContain("May");
  });

  it("falls back to curated bestMonths", () => {
    expect(
      getBestSeasonLabel({ bestMonths: [6, 7, 8], kiteableHoursByMonth: undefined }),
    ).toBe("Jun–Aug");
  });
});
