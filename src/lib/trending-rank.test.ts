import { describe, it, expect } from "vitest";
import { rankTrendingToday, rankTrendingWorldwide } from "./trending-rank";
import type { HourlyWind, KiteSpot } from "@/types";

function spot(
  id: string,
  overrides: Partial<KiteSpot> = {},
): KiteSpot {
  return {
    id,
    locationSlug: id,
    name: overrides.name ?? id,
    country: overrides.country ?? `Test-${id}`,
    lat: overrides.lat ?? 0,
    lon: overrides.lon ?? 0,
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

function strongWeek(speed: number, windDirectionDeg = 90): HourlyWind[] {
  const out: HourlyWind[] = [];
  for (let d = 1; d <= 14; d++) {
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
  it("excludes spots below the 4★ floor", () => {
    const spots = [spot("calm"), spot("windy", { name: "Windy" })];
    const forecasts = new Map<string, HourlyWind[]>([
      ["calm", strongWeek(8)],
      ["windy", strongWeek(22)],
    ]);
    const cards = rankTrendingWorldwide(spots, forecasts, "kite", 10, 4);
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
      ["a", strongWeek(18)],
      ["b", strongWeek(24)],
      ["c", strongWeek(20)],
    ]);
    const cards = rankTrendingWorldwide(spots, forecasts, "kite", 10, 4);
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

  it("keeps at most one destination per country when the world list is full", () => {
    const spots = [
      spot("sal", { name: "Sal", country: "Cape Verde", destinationId: "sid" }),
      spot("bvc", { name: "Boa Vista", country: "Cape Verde", destinationId: "bvc" }),
      spot("vxe", { name: "Sao Vicente", country: "Cape Verde", destinationId: "vxe" }),
      spot("kal", { name: "Kalpitiya", country: "Sri Lanka", destinationId: "cmb" }),
      spot("freo", { name: "Fremantle", country: "Australia", destinationId: "per" }),
    ];
    const forecasts = new Map(
      spots.map((s) => [s.id, strongWeek(24)] as const),
    );
    const cards = rankTrendingWorldwide(spots, forecasts, "kite", 10, 4);
    expect(cards.filter((c) => c.country === "Cape Verde")).toHaveLength(1);
    expect(new Set(cards.map((c) => c.country)).size).toBe(3);
  });

  it("clusters by destinationId and keeps siblings", () => {
    const spots = [
      spot("main", { name: "Main", destinationId: "dest-1" }),
      spot("sib", { name: "Sibling", destinationId: "dest-1" }),
      spot("other", { name: "Other", destinationId: "dest-2" }),
    ];
    const forecasts = new Map<string, HourlyWind[]>([
      ["main", strongWeek(22)],
      ["sib", strongWeek(21)],
      ["other", strongWeek(20)],
    ]);
    const cards = rankTrendingWorldwide(spots, forecasts, "kite", 10, 4);
    const dest1 = cards.find((c) => c.destinationId === "dest-1");
    expect(dest1).toBeDefined();
    expect(dest1!.spotId).toBe("main");
    expect(dest1!.siblingNames).toContain("Sibling");
    expect(cards.filter((c) => c.destinationId === "dest-1")).toHaveLength(1);
  });

  it("skips spots with no forecast coverage", () => {
    const spots = [spot("missing"), spot("present", { name: "Present" })];
    const forecasts = new Map<string, HourlyWind[]>([
      ["present", strongWeek(22)],
    ]);
    const cards = rankTrendingWorldwide(spots, forecasts, "kite", 10, 4);
    expect(cards.every((c) => c.spotId === "present")).toBe(true);
  });

  it("backfills below the 4★ floor when fewer than six destinations qualify", () => {
    const spots = Array.from({ length: 8 }, (_, i) =>
      spot(`s${i}`, { name: `S${i}`, destinationId: `dest-${i}` }),
    );
    const forecasts = new Map(
      spots.map((s, i) => {
        // First 3 strong, next 4 moderate (3.5–3.9★ range via wind speed)
        const speed = i < 3 ? 22 : i < 7 ? 18 : 8;
        return [s.id, strongWeek(speed)] as const;
      }),
    );
    const cards = rankTrendingWorldwide(spots, forecasts, "kite", 10, 4);
    expect(cards.length).toBeGreaterThanOrEqual(6);
    expect(cards.filter((c) => c.windValueStars >= 4).length).toBeGreaterThan(0);
  });

  it("respects the display limit", () => {
    const spots = Array.from({ length: 5 }, (_, i) =>
      spot(`s${i}`, { name: `S${i}` }),
    );
    const forecasts = new Map(
      spots.map((s) => [s.id, strongWeek(22)] as const),
    );
    const cards = rankTrendingWorldwide(spots, forecasts, "kite", 3, 4);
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
      ["bird-island-corpus", strongWeek(22, 270)],
      ["open-water", strongWeek(22, 90)],
    ]);
    const cards = rankTrendingWorldwide(spots, forecasts, "kite", 10, 4);
    expect(cards.some((c) => c.spotId === "bird-island-corpus")).toBe(false);
    expect(cards.some((c) => c.spotId === "open-water")).toBe(true);
  });
});

describe("rankTrendingToday", () => {
  it("excludes spots below 10 kt today", () => {
    const spots = [
      spot("calm", { name: "Calm" }),
      spot("windy", { name: "Windy" }),
    ];
    const forecasts = new Map<string, HourlyWind[]>([
      ["calm", dayForecast("2026-09-25", 9)],
      ["windy", dayForecast("2026-09-25", 22)],
    ]);
    const cards = rankTrendingToday(spots, forecasts, 10, 10);
    expect(cards.every((c) => c.avgWindSpeedKts >= 10)).toBe(true);
    expect(cards.some((c) => c.spotId === "calm")).toBe(false);
    expect(cards.some((c) => c.spotId === "windy")).toBe(true);
  });

  it("includes spots at 10–14 kt that the old 15 kt floor dropped", () => {
    const spots = [
      spot("mid", { name: "Mid" }),
      spot("strong", { name: "Strong" }),
    ];
    const forecasts = new Map<string, HourlyWind[]>([
      ["mid", dayForecast("2026-09-25", 12)],
      ["strong", dayForecast("2026-09-25", 22)],
    ]);
    const cards = rankTrendingToday(spots, forecasts);
    expect(cards.some((c) => c.spotId === "mid")).toBe(true);
    expect(cards.some((c) => c.spotId === "strong")).toBe(true);
  });

  it("returns no cards when nothing worldwide is at 10 kt (no sub-floor / 3.2★ backfill)", () => {
    const spots = Array.from({ length: 8 }, (_, i) =>
      spot(`s${i}`, { name: `S${i}`, destinationId: `dest-${i}` }),
    );
    const forecasts = new Map(
      spots.map((s) => [s.id, dayForecast("2026-09-25", 8)] as const),
    );
    const cards = rankTrendingToday(spots, forecasts, 10, 10);
    expect(cards).toEqual([]);
  });

  it("uses live today stars, not a cloned climatology 4.4", () => {
    const spots = [
      spot("a", { name: "A", destinationId: "dest-a" }),
      spot("b", { name: "B", destinationId: "dest-b" }),
    ];
    const forecasts = new Map<string, HourlyWind[]>([
      ["a", dayForecast("2026-09-25", 20)],
      ["b", dayForecast("2026-09-25", 24)],
    ]);
    const cards = rankTrendingToday(spots, forecasts, 10, 20);
    expect(cards).toHaveLength(2);
    const stars = cards.map((c) => c.windValueStars);
    expect(new Set(stars).size).toBeGreaterThan(1);
    expect(stars.every((s) => s === 4.4)).toBe(false);
    const stronger = cards.find((c) => c.spotId === "b");
    const floor = cards.find((c) => c.spotId === "a");
    expect(stronger!.windValueStars).toBeGreaterThan(floor!.windValueStars);
  });

  it("ranks windiest today first", () => {
    const spots = [
      spot("a", { name: "A" }),
      spot("b", { name: "B" }),
      spot("c", { name: "C" }),
    ];
    const forecasts = new Map<string, HourlyWind[]>([
      ["a", dayForecast("2026-09-25", 21)],
      ["b", dayForecast("2026-09-25", 28)],
      ["c", dayForecast("2026-09-25", 24)],
    ]);
    const cards = rankTrendingToday(spots, forecasts, 10, 20);
    expect(cards.map((c) => c.spotId)).toEqual(["b", "c", "a"]);
  });

  it("clusters by destinationId", () => {
    const spots = [
      spot("main", { name: "Main", destinationId: "dest-1" }),
      spot("sib", { name: "Sibling", destinationId: "dest-1" }),
      spot("other", { name: "Other", destinationId: "dest-2" }),
    ];
    const forecasts = new Map<string, HourlyWind[]>([
      ["main", dayForecast("2026-09-25", 24)],
      ["sib", dayForecast("2026-09-25", 21)],
      ["other", dayForecast("2026-09-25", 20)],
    ]);
    const cards = rankTrendingToday(spots, forecasts, 10, 20);
    const dest1 = cards.find((c) => c.destinationId === "dest-1");
    expect(dest1!.spotId).toBe("main");
    expect(dest1!.siblingNames).toContain("Sibling");
    expect(cards.filter((c) => c.destinationId === "dest-1")).toHaveLength(1);
  });

  it("dedupes Cape Verde island-group spots to at most two cards", () => {
    const spots = [
      spot("sal", {
        name: "Sal",
        country: "Cape Verde",
        lat: 16.716667,
        lon: -22.933333,
        destinationId: "sid",
      }),
      spot("santa-maria-sal-kite", {
        name: "Santa Maria (Sal)",
        country: "Cape Verde",
        lat: 16.598,
        lon: -22.905,
        destinationId: "santa-maria-sal-kite",
      }),
      spot("cape-verde-boa-vista", {
        name: "Boa Vista",
        country: "Cape Verde",
        lat: 16.13,
        lon: -22.83,
        destinationId: "bvc",
      }),
      spot("cape-verde-sao-vicente", {
        name: "São Vicente",
        country: "Cape Verde",
        lat: 16.91,
        lon: -24.94,
        destinationId: "vxe",
      }),
      spot("tarifa", {
        name: "Tarifa",
        country: "Spain",
        lat: 36.01,
        lon: -5.6,
        destinationId: "xry",
      }),
    ];
    const forecasts = new Map(
      spots.map((s) => [s.id, dayForecast("2026-09-25", 22)] as const),
    );
    const cards = rankTrendingToday(spots, forecasts, 16, 10);
    const cv = cards.filter((c) => c.country === "Cape Verde");
    expect(cv.length).toBeLessThanOrEqual(2);
    expect(cv.length).toBe(2);
    expect(cv[0].spotId).toBe("sal");
    expect(cv[0].siblingNames).toEqual(
      expect.arrayContaining(["Santa Maria (Sal)", "Boa Vista"]),
    );
    expect(cv[1].spotId).toBe("cape-verde-sao-vicente");
    expect(cards.some((c) => c.spotId === "tarifa")).toBe(true);
  });
});
