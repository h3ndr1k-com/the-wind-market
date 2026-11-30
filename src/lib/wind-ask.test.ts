import { describe, expect, it, vi } from "vitest";
import { parseWindAskIntentHeuristic } from "@/lib/wind-ask-intent";
import { runWindAsk } from "@/lib/wind-ask";
import { getAllSpots } from "@/lib/spots-db";

vi.mock("@/lib/wind-api", () => ({
  fetchCachedWindForecasts: vi.fn(async (spots: { id: string }[]) => {
    const map = new Map<string, { time: string; windSpeedKts: number; gustSpeedKts: number; windDirectionDeg: number }[]>();
    for (const s of spots) {
      // Synthetic daytime hours ≥18 kts across the window so ranking has signal.
      const hours = [];
      for (let day = 7; day <= 10; day++) {
        for (let h = 10; h <= 16; h++) {
          hours.push({
            time: `2026-12-${String(day).padStart(2, "0")}T${String(h).padStart(2, "0")}:00`,
            windSpeedKts: 20,
            gustSpeedKts: 24,
            windDirectionDeg: 90,
          });
        }
      }
      map.set(s.id, hours);
    }
    return map;
  }),
  getForecastCacheAgeMin: vi.fn(() => 12),
}));

describe("runWindAsk", () => {
  it("ranks Caribbean spots from constrained intent without inventing filters", async () => {
    const intent = parseWindAskIntentHeuristic(
      "Where looks windy in the Caribbean next week?",
      { now: new Date(2026, 10, 30) },
    );
    const spots = await getAllSpots();
    const result = await runWindAsk({ intent, spots, origin: "YUL" });

    expect(result.clarifyQuestion).toBeNull();
    expect(result.filters.region).toBe("Caribbean");
    expect(result.filters.depart).toBe("2026-12-07");
    expect(result.results.length).toBeGreaterThan(0);
    expect(result.results[0].href).toMatch(/^\/spots\//);
    expect(result.results[0].avgWindKts).toBeGreaterThan(0);
    expect(result.results.every((r) => r.kiteableDaysPct > 0)).toBe(true);
    expect(result.answer).toContain("Open-Meteo");
    expect(result.dealsHref).toContain("dest_type=region");
    expect(result.dealsHref).toContain("Caribbean");
  });

  it("treats out-of-window cache as zero coverage", async () => {
    const { fetchCachedWindForecasts } = await import("@/lib/wind-api");
    vi.mocked(fetchCachedWindForecasts).mockImplementationOnce(async (spots) => {
      const map = new Map();
      for (const s of spots as { id: string }[]) {
        // Hours exist, but only in November — outside Dec 7–13 ask.
        map.set(s.id, [
          {
            time: "2026-11-15T12:00",
            windSpeedKts: 22,
            gustSpeedKts: 26,
            windDirectionDeg: 90,
          },
        ]);
      }
      return map;
    });

    const intent = parseWindAskIntentHeuristic(
      "Where looks windy in the Caribbean next week?",
      { now: new Date(2026, 10, 30) },
    );
    const spots = await getAllSpots();
    const result = await runWindAsk({ intent, spots, origin: "YUL" });
    expect(result.forecast.coveragePct).toBe(0);
    expect(result.results).toHaveLength(0);
    expect(result.answer).toMatch(/too thin|coverage/i);
  });
});
