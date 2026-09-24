import { beforeEach, describe, expect, it, vi } from "vitest";
import type { HourlyWind } from "@/types";
import { TRENDING_COUNT } from "@/lib/trending-window";

vi.mock("@/lib/wind-api", () => ({
  fetchAllWindForecasts: vi.fn(),
}));

import { fetchAllWindForecasts } from "@/lib/wind-api";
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
    vi.mocked(fetchAllWindForecasts).mockReset();
  });

  it("uses today's forecast kts for the displayed 10 only, not climatology 18", async () => {
    vi.mocked(fetchAllWindForecasts).mockImplementation(async (spots) => {
      expect(spots.length).toBeLessThanOrEqual(TRENDING_COUNT);
      const out = new Map<string, HourlyWind[]>();
      spots.forEach((s, i) => {
        out.set(s.id, daytime("2026-09-24", 11 + i * 2));
      });
      return out;
    });

    const cards = await loadHomepageTrendingCards(
      new Date(Date.UTC(2026, 8, 24)),
    );
    expect(cards).toHaveLength(TRENDING_COUNT);
    expect(fetchAllWindForecasts).toHaveBeenCalledTimes(1);
    const fetched = vi.mocked(fetchAllWindForecasts).mock.calls[0][0];
    expect(fetched).toHaveLength(TRENDING_COUNT);
    const kts = cards.map((c) => c.avgWindSpeedKts);
    expect(kts.every((n) => n > 0)).toBe(true);
    expect(kts.every((n) => n === 18)).toBe(false);
    expect(kts[0]).toBeGreaterThanOrEqual(kts[kts.length - 1]);
    expect(new Set(cards.map((c) => c.country)).size).toBeGreaterThanOrEqual(3);
  });
});
