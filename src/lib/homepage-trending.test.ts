import { beforeEach, describe, expect, it, vi } from "vitest";
import type { HourlyWind } from "@/types";
import { TRENDING_COUNT } from "@/lib/trending-window";

vi.mock("@/lib/wind-api", () => ({
  fetchCachedWindForecasts: vi.fn(),
  fetchAllWindForecasts: vi.fn(),
}));

import {
  fetchAllWindForecasts,
  fetchCachedWindForecasts,
} from "@/lib/wind-api";
import {
  clearHomepageTrendingWindCache,
  loadHomepageTrendingCards,
} from "./homepage-trending";

function daytime(date: string, speed: number): HourlyWind[] {
  return Array.from({ length: 11 }, (_, i) => ({
    time: `${date}T${String(8 + i).padStart(2, "0")}:00`,
    windSpeedKts: speed,
    windDirectionDeg: 90,
    gustSpeedKts: speed + 2,
  }));
}

describe("loadHomepageTrendingCards", () => {
  beforeEach(() => {
    clearHomepageTrendingWindCache();
    vi.mocked(fetchCachedWindForecasts).mockReset();
    vi.mocked(fetchAllWindForecasts).mockReset();
  });

  it("uses cached today kts, not climatology 18, and does not scan Open-Meteo when L2 is warm", async () => {
    vi.mocked(fetchCachedWindForecasts).mockImplementation(async (spots) => {
      const out = new Map<string, HourlyWind[]>();
      spots.forEach((s, i) => {
        out.set(s.id, daytime("2026-09-24", 12 + i * 3));
      });
      return out;
    });

    const cards = await loadHomepageTrendingCards(
      new Date(Date.UTC(2026, 8, 24)),
    );
    expect(cards).toHaveLength(TRENDING_COUNT);
    expect(fetchAllWindForecasts).not.toHaveBeenCalled();
    const kts = cards.map((c) => c.avgWindSpeedKts);
    expect(kts.every((n) => n > 0)).toBe(true);
    expect(new Set(kts).size).toBeGreaterThan(1);
    expect(kts.every((n) => n === 18)).toBe(false);
    expect(kts[0]).toBeGreaterThanOrEqual(kts[kts.length - 1]);
    expect(new Set(cards.map((c) => c.country)).size).toBeGreaterThanOrEqual(3);
  });
});
