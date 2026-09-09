import { describe, it, expect } from "vitest";
import {
  MIN_TRENDING_STARS,
  MIN_TRENDING_WIND_KTS,
  passesTrendingWindFloor,
  passesTrendingWindKts,
} from "./trending-window";

describe("passesTrendingWindFloor", () => {
  it("uses a 4.5 live display floor", () => {
    expect(MIN_TRENDING_STARS).toBe(4.5);
  });

  it("keeps cards while wind is still loading", () => {
    expect(passesTrendingWindFloor(null)).toBe(true);
  });

  it("keeps cards at or above the floor", () => {
    expect(passesTrendingWindFloor(4.5)).toBe(true);
    expect(passesTrendingWindFloor(5)).toBe(true);
  });

  it("drops calm and near-miss live scores", () => {
    expect(passesTrendingWindFloor(0.5)).toBe(false);
    expect(passesTrendingWindFloor(1)).toBe(false);
    expect(passesTrendingWindFloor(4.4)).toBe(false);
  });
});

describe("passesTrendingWindKts", () => {
  it("uses a 4 kts live display floor", () => {
    expect(MIN_TRENDING_WIND_KTS).toBe(4);
  });

  it("keeps cards while wind is still loading", () => {
    expect(passesTrendingWindKts(null)).toBe(true);
  });

  it("keeps cards at or above the floor", () => {
    expect(passesTrendingWindKts(4)).toBe(true);
    expect(passesTrendingWindKts(18)).toBe(true);
  });

  it("drops weak live wind readings", () => {
    expect(passesTrendingWindKts(3.9)).toBe(false);
    expect(passesTrendingWindKts(2)).toBe(false);
    expect(passesTrendingWindKts(0)).toBe(false);
  });
});
