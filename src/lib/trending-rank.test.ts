import { describe, it, expect } from "vitest";
import { rankTrendingWorldwide } from "./trending-rank";
import type { HourlyWind, KiteSpot } from "@/types";

function spot(
  id: string,
  overrides: Partial<KiteSpot> = {},
): KiteSpot {
  return {
    id,
    locationSlug: id,
    name: overrides.name ?? id,
    country: overrides.country ?? "Test",
    lat: 0,
    lon: 0,
    conditions: ["flat"],
    skillLevels: ["intermediate"],
    bestMonths: [1],
    nearestAirport: "AAA",
    destinationId: overrides.destinationId,
    ...overrides,
  };
}

function dayForecast(
  date: string,
  speed: number,
  windDirectionDeg = 90,
): HourlyWind[] {
  return Array.from({ length: 11 }, (_, i) => ({
    time: `${date}T${String(8 + i).padStart(2, "0")}:00`,
    windSpeedKts: speed,
    windDirectionDeg,
    gustSpeedKts: speed + 2,
  }));
}

function strongDays(
  speed: number,
  windDirectionDeg = 90,
  startDay = 1,
  count = 3,
): HourlyWind[] {
  const out: HourlyWind[] = [];
  for (let d = startDay; d < startDay + count; d++) {
    out.push(
      ...dayForecast(
        `2026-09-${String(d).padStart(2, "0")}`,
        speed,
        windDirectionDeg,
      ),
    );
  }
  return out;
}

describe("rankTrendingWorldwide", () => {
  it("excludes spots that are not rideable", () => {
    const spots = [spot("calm"), spot("windy", { name: "Windy" })];
    const forecasts = new Map<string, HourlyWind[]>([
      ["calm", strongDays(8)],
      ["windy", strongDays(22)],
    ]);
    const cards = rankTrendingWorldwide(spots, forecasts, "kite", 10);
    expect(cards.every((c) => c.windValueStars >= 4)).toBe(true);
    expect(cards.some((c) => c.spotId === "calm")).toBe(false);
    expect(cards.some((c) => c.spotId === "windy")).toBe(true);
  });

  it("sorts windiest first by stars then kts", () => {
    const spots = [
      spot("a", { name: "A" }),
      spot("b", { name: "B" }),
      spot("c", { name: "C" }),
    ];
    const forecasts = new Map<string, HourlyWind[]>([
      ["a", strongDays(18)],
      ["b", strongDays(24)],
      ["c", strongDays(20)],
    ]);
    const cards = rankTrendingWorldwide(spots, forecasts, "kite", 10);
    expect(cards.length).toBeGreaterThanOrEqual(2);
    for (let i = 1; i < cards.length; i++) {
      const prev = cards[i - 1];
      const cur = cards[i];
      expect(prev.windValueStars).toBeGreaterThanOrEqual(cur.windValueStars);
      if (prev.windValueStars === cur.windValueStars) {
        expect(prev.avgWindSpeedKts).toBeGreaterThanOrEqual(cur.avgWindSpeedKts);
      }
    }
  });

  it("clusters by destinationId and keeps siblings", () => {
    const spots = [
      spot("main", { name: "Main", destinationId: "dest-1" }),
      spot("sib", { name: "Sibling", destinationId: "dest-1" }),
      spot("other", { name: "Other", destinationId: "dest-2" }),
    ];
    const forecasts = new Map<string, HourlyWind[]>([
      ["main", strongDays(22)],
      ["sib", strongDays(21)],
      ["other", strongDays(20)],
    ]);
    const cards = rankTrendingWorldwide(spots, forecasts, "kite", 10);
    const dest1 = cards.find((c) => c.destinationId === "dest-1");
    expect(dest1).toBeDefined();
    expect(dest1!.spotId).toBe("main");
    expect(dest1!.siblingNames).toContain("Sibling");
    expect(cards.filter((c) => c.destinationId === "dest-1")).toHaveLength(1);
  });

  it("skips spots with no forecast coverage", () => {
    const spots = [spot("missing"), spot("present", { name: "Present" })];
    const forecasts = new Map<string, HourlyWind[]>([
      ["present", strongDays(22)],
    ]);
    const cards = rankTrendingWorldwide(spots, forecasts, "kite", 10);
    expect(cards.every((c) => c.spotId === "present")).toBe(true);
  });

  it("does not backfill spots with only one kiteable day", () => {
    const spots = Array.from({ length: 8 }, (_, i) =>
      spot(`s${i}`, { name: `S${i}`, destinationId: `dest-${i}` }),
    );
    const forecasts = new Map(
      spots.map((s, i) => {
        const hourly =
          i < 3
            ? strongDays(22)
            : [
                ...dayForecast("2026-09-01", 22),
                ...dayForecast("2026-09-02", 6),
                ...dayForecast("2026-09-03", 6),
              ];
        return [s.id, hourly] as const;
      }),
    );
    const cards = rankTrendingWorldwide(spots, forecasts, "kite", 10);
    expect(cards).toHaveLength(3);
  });

  it("respects the display limit", () => {
    const spots = Array.from({ length: 5 }, (_, i) =>
      spot(`s${i}`, { name: `S${i}` }),
    );
    const forecasts = new Map(
      spots.map((s) => [s.id, strongDays(22)] as const),
    );
    const cards = rankTrendingWorldwide(spots, forecasts, "kite", 3);
    expect(cards).toHaveLength(3);
  });

  it("does not rank a 4★-speed spot whose forecast wind is offshore", () => {
    const spots = [
      spot("bird-island-corpus", {
        name: "Bird Island",
        destinationId: "dest-bird",
      }),
      spot("open-water", { name: "Open Water", destinationId: "dest-open" }),
    ];
    const forecasts = new Map<string, HourlyWind[]>([
      ["bird-island-corpus", strongDays(22, 270)],
      ["open-water", strongDays(22, 90)],
    ]);
    const cards = rankTrendingWorldwide(spots, forecasts, "kite", 10);
    expect(cards.some((c) => c.spotId === "bird-island-corpus")).toBe(false);
    expect(cards.some((c) => c.spotId === "open-water")).toBe(true);
  });

  it("copies rideable min–max onto ranked cards", () => {
    const spots = [spot("range", { name: "Range" })];
    const forecasts = new Map<string, HourlyWind[]>([
      [
        "range",
        [
          ...dayForecast("2026-09-01", 20),
          ...dayForecast("2026-09-02", 25),
          ...dayForecast("2026-09-03", 22),
        ],
      ],
    ]);
    const cards = rankTrendingWorldwide(spots, forecasts, "kite", 10);
    expect(cards).toHaveLength(1);
    expect(cards[0].minRideableKts).toBe(20);
    expect(cards[0].maxRideableKts).toBe(25);
  });
});
