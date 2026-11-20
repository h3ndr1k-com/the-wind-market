import { describe, it, expect } from "vitest";
import {
  MIN_TRENDING_STARS,
  MIN_TRENDING_TODAY_KTS,
  TRENDING_COUNT,
  getHomepageTrendingCards,
  passesTrendingTodayKtsFloor,
  passesTrendingWindFloor,
  trendingEntries,
  trendingEntriesToCards,
} from "./trending-window";

describe("passesTrendingWindFloor", () => {
  it("uses a 4.0 live display floor", () => {
    expect(MIN_TRENDING_STARS).toBe(4);
  });

  it("keeps cards while wind is still loading", () => {
    expect(passesTrendingWindFloor(null)).toBe(true);
  });

  it("keeps cards at or above the floor", () => {
    expect(passesTrendingWindFloor(4)).toBe(true);
    expect(passesTrendingWindFloor(4.5)).toBe(true);
    expect(passesTrendingWindFloor(5)).toBe(true);
  });

  it("drops below the floor", () => {
    expect(passesTrendingWindFloor(0.5)).toBe(false);
    expect(passesTrendingWindFloor(1)).toBe(false);
    expect(passesTrendingWindFloor(3.9)).toBe(false);
  });
});

describe("passesTrendingTodayKtsFloor", () => {
  it("uses a 10 kt live floor", () => {
    expect(MIN_TRENDING_TODAY_KTS).toBe(10);
  });

  it("keeps cards at or above 10 kt", () => {
    expect(passesTrendingTodayKtsFloor(10)).toBe(true);
    expect(passesTrendingTodayKtsFloor(15)).toBe(true);
    expect(passesTrendingTodayKtsFloor(24)).toBe(true);
  });

  it("drops below 10 kt", () => {
    expect(passesTrendingTodayKtsFloor(9)).toBe(false);
    expect(passesTrendingTodayKtsFloor(8)).toBe(false);
    expect(passesTrendingTodayKtsFloor(5)).toBe(false);
  });
});

describe("getHomepageTrendingCards", () => {
  it("returns static climatology cards for the UTC month (no forecast)", () => {
    const today = new Date(Date.UTC(2026, 8, 16)); // September
    const cards = getHomepageTrendingCards(today);
    expect(cards.length).toBe(TRENDING_COUNT);
    expect(cards.length).toBeGreaterThan(0);
    for (const card of cards) {
      expect(card.avgWindSpeedKts).toBeGreaterThan(0);
      expect(card.spotId).toBeTruthy();
      expect(card.nearestAirport).toBeTruthy();
      expect(card.skillLevels.length).toBeGreaterThan(0);
    }
    // Snapshot fills the display head with unique countries (Cape Verde
    // cluster fix), then remaining destinations. Stars are not globally
    // monotonic across that concat.
    const head = cards.slice(0, Math.min(10, cards.length));
    expect(new Set(head.map((c) => c.country)).size).toBe(head.length);
  });

  it("matches trendingEntries head enriched via trendingEntriesToCards", () => {
    const today = new Date(Date.UTC(2026, 0, 15));
    const entries = trendingEntries(today).slice(0, TRENDING_COUNT);
    const viaHelper = getHomepageTrendingCards(today);
    const viaMap = trendingEntriesToCards(entries);
    expect(viaHelper.map((c) => c.spotId)).toEqual(viaMap.map((c) => c.spotId));
    expect(viaHelper.map((c) => c.avgWindSpeedKts)).toEqual(
      viaMap.map((c) => c.avgWindSpeedKts),
    );
  });

  it("ranks worldwide wind, not a home-airport or origin slice", () => {
    expect(getHomepageTrendingCards.length).toBeLessThanOrEqual(2);
    for (const month of [1, 4, 7, 9, 12]) {
      const cards = getHomepageTrendingCards(
        new Date(Date.UTC(2026, month - 1, 15)),
      );
      expect(cards.length).toBe(TRENDING_COUNT);
      const countries = new Set(cards.map((c) => c.country));
      expect(countries.size).toBeGreaterThanOrEqual(3);
      // Snapshot pool floor is 3★ (honest climatology can't fill 16 at 4★ in
      // shoulder months); the row still leads with a ≥4★ spot.
      expect(cards.every((c) => c.windValueStars >= 3)).toBe(true);
      expect(cards[0].windValueStars).toBeGreaterThanOrEqual(4);
    }
  });
});

describe("trending snapshot pool", () => {
  it("has at least TRENDING_COUNT honest-climatology entries every month", () => {
    for (let month = 1; month <= 12; month++) {
      const entries = trendingEntries(new Date(Date.UTC(2026, month - 1, 15)));
      expect(entries.length, `month ${month}`).toBeGreaterThanOrEqual(TRENDING_COUNT);
      for (const e of entries) {
        expect(e.windValueStars).toBeGreaterThanOrEqual(3);
        // Real hours/day ≥ 15 kt over a 10 h window — never knots-as-hours.
        expect(e.kiteableHoursPerDay).toBeLessThanOrEqual(10);
      }
    }
  });
});
