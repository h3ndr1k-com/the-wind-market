import { describe, expect, it, vi } from "vitest";
import {
  shouldServeTrendingFixture,
  trendingFixtureCards,
} from "./trending-fixture";
import { MIN_TRENDING_TODAY_KTS } from "./trending-window";

describe("trendingFixtureCards", () => {
  it("returns snapshot cards that already clear the 10 kt floor", () => {
    const cards = trendingFixtureCards(new Date(Date.UTC(2026, 9, 29)));
    expect(cards.length).toBeGreaterThan(0);
    expect(cards.every((c) => c.avgWindSpeedKts >= MIN_TRENDING_TODAY_KTS)).toBe(
      true,
    );
    expect(cards.every((c) => c.spotId && c.name && c.country)).toBe(true);
  });
});

describe("shouldServeTrendingFixture", () => {
  it("is only true under next dev, never production", () => {
    vi.stubEnv("NODE_ENV", "production");
    expect(shouldServeTrendingFixture()).toBe(false);
    vi.stubEnv("NODE_ENV", "development");
    expect(shouldServeTrendingFixture()).toBe(true);
    vi.unstubAllEnvs();
  });
});
