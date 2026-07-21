import { describe, expect, it } from "vitest";
import { selectDisplayDealIds } from "./deal-result-selection";

describe("selectDisplayDealIds", () => {
  it("does not pad recommendations with low-wind or missing-fare cards", () => {
    const ids = selectDisplayDealIds([
      { id: "windy-priced", ridePct: 85, hasPrice: true },
      { id: "windy-missing", ridePct: 100, hasPrice: false },
      { id: "weak-priced", ridePct: 33, hasPrice: true },
    ], 40);
    expect([...ids]).toEqual(["windy-priced"]);
  });

  it("falls back to priced results when none meets the wind floor", () => {
    const ids = selectDisplayDealIds([
      { id: "priced", ridePct: 30, hasPrice: true },
      { id: "missing", ridePct: 90, hasPrice: false },
    ], 40);
    expect([...ids]).toEqual(["priced"]);
  });

  it("preserves fallback-link results when the provider returns no fares", () => {
    const ids = selectDisplayDealIds([
      { id: "a", ridePct: 80, hasPrice: false },
      { id: "b", ridePct: 60, hasPrice: false },
    ], 40);
    expect([...ids]).toEqual(["a", "b"]);
  });

  it("preserves the complete wind ranking when fares are not required", () => {
    const ids = selectDisplayDealIds([
      { id: "windy-missing", ridePct: 100, hasPrice: false },
      { id: "windy-priced", ridePct: 80, hasPrice: true },
      { id: "weak-priced", ridePct: 30, hasPrice: true },
    ], 40, false);

    expect([...ids]).toEqual(["windy-missing", "windy-priced", "weak-priced"]);
  });
});
