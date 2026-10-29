import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";
import type { HourlyWind } from "@/types";
import { TRENDING_COUNT } from "@/lib/trending-window";

vi.mock("@/lib/wind-api", () => ({
  fetchCachedWindForecasts: vi.fn(),
}));

const readWarm = vi.hoisted(() =>
  vi.fn(async (): Promise<unknown> => null),
);
vi.mock("@/lib/trending-warm-cache", () => ({
  readTrendingWarmBundle: () => readWarm(),
}));

vi.mock("@/lib/spots-db", async () => {
  const { KITE_SPOTS } = await import("./spots-data");
  const byId = new Map(KITE_SPOTS.map((s) => [s.id, s]));
  return {
    getAllSpots: vi.fn(async () => KITE_SPOTS),
    getSpotsByIds: (ids: readonly string[]) => {
      const out = [];
      for (const id of ids) {
        const spot = byId.get(id);
        if (spot) out.push(spot);
      }
      return out;
    },
  };
});

import { fetchCachedWindForecasts } from "@/lib/wind-api";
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
    vi.mocked(fetchCachedWindForecasts).mockResolvedValue(new Map());
    readWarm.mockReset();
    readWarm.mockResolvedValue(null);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
  });

  it("prefers warm-wind today list over forecast scan", async () => {
    readWarm.mockResolvedValue({
      kind: "trending_bundle_v1",
      computedAt: Date.now(),
      today: [
        {
          spotId: "tarifa",
          destinationId: "tarifa",
          name: "Tarifa",
          country: "Spain",
          skillLevels: ["intermediate"],
          conditions: ["chop"],
          windValueStars: 4.2,
          avgWindSpeedKts: 24,
          siblingNames: [],
          nearestAirport: "XRY",
          beginnerFriendly: false,
          bestSeasonLabel: "May-Sep",
        },
      ],
      bySport: { kite: [], wing: [], windsurf: [] },
    });

    const cards = await loadHomepageTrendingCards(
      new Date(Date.UTC(2026, 8, 24)),
    );
    expect(cards).toHaveLength(1);
    expect(cards[0].spotId).toBe("tarifa");
    expect(fetchCachedWindForecasts).not.toHaveBeenCalled();
  });

  it("keeps only live spots at ≥10 kt today and does not backfill 8 kt cards", async () => {
    vi.mocked(fetchCachedWindForecasts).mockImplementation(async (spots) => {
      const out = new Map<string, HourlyWind[]>();
      spots.forEach((s, i) => {
        out.set(s.id, daytime("2026-09-24", i === 0 ? 26 : 8));
      });
      return out;
    });

    const cards = await loadHomepageTrendingCards(
      new Date(Date.UTC(2026, 8, 24)),
    );
    expect(fetchCachedWindForecasts).toHaveBeenCalledWith(
      expect.any(Array),
      { backgroundRefresh: false },
    );
    expect(cards.length).toBeGreaterThanOrEqual(1);
    expect(cards.length).toBeLessThanOrEqual(TRENDING_COUNT);
    expect(cards.every((c) => c.avgWindSpeedKts >= 10)).toBe(true);
    expect(cards.some((c) => c.avgWindSpeedKts === 8)).toBe(false);
  });

  it("returns no cards when nothing live is at 10 kt (no climatology dummy)", async () => {
    vi.mocked(fetchCachedWindForecasts).mockImplementation(async (spots) => {
      const out = new Map<string, HourlyWind[]>();
      for (const s of spots) out.set(s.id, daytime("2026-09-24", 8));
      return out;
    });

    const cards = await loadHomepageTrendingCards(
      new Date(Date.UTC(2026, 8, 24)),
    );
    expect(cards).toEqual([]);
  });

  it("does not pin an empty memo for the full TTL — re-reads after short incomplete TTL", async () => {
    vi.useFakeTimers();
    const today = new Date(Date.UTC(2026, 8, 24, 12, 0, 0));
    vi.setSystemTime(today);

    let cacheReads = 0;
    vi.mocked(fetchCachedWindForecasts).mockImplementation(async (spots) => {
      cacheReads += 1;
      const out = new Map<string, HourlyWind[]>();
      for (const s of spots) out.set(s.id, daytime("2026-09-24", 8));
      return out;
    });

    const first = await loadHomepageTrendingCards(today);
    expect(first).toEqual([]);
    const readsAfterEmpty = cacheReads;

    vi.setSystemTime(today.getTime() + 30_000);
    expect((await loadHomepageTrendingCards(today)).length).toBe(0);
    expect(cacheReads).toBe(readsAfterEmpty);

    vi.setSystemTime(today.getTime() + 61_000);
    await loadHomepageTrendingCards(today);
    expect(cacheReads).toBeGreaterThan(readsAfterEmpty);
  });

  it("uses worldwide L2 hits, not only the climatology snapshot head", async () => {
    vi.mocked(fetchCachedWindForecasts).mockImplementation(async (spots) => {
      const tarifa = spots.find((s) => s.id === "tarifa");
      expect(tarifa).toBeDefined();
      const out = new Map<string, HourlyWind[]>();
      out.set("tarifa", daytime("2026-09-24", 28));
      return out;
    });

    const cards = await loadHomepageTrendingCards(
      new Date(Date.UTC(2026, 8, 24)),
    );
    expect(cards.some((c) => c.spotId === "tarifa")).toBe(true);
    expect(cards[0].avgWindSpeedKts).toBe(28);
    expect(cards[0].windValueStars).not.toBe(4.4);
  });

  it("does not clone the same climatology star onto every live card", async () => {
    const speeds = new Map<string, number>();
    vi.mocked(fetchCachedWindForecasts).mockImplementation(async (spots) => {
      const out = new Map<string, HourlyWind[]>();
      spots.forEach((s) => {
        if (!speeds.has(s.id)) {
          speeds.set(s.id, speeds.size < 3 ? 26 : speeds.size < 6 ? 18 : 12);
        }
        out.set(s.id, daytime("2026-09-24", speeds.get(s.id)!));
      });
      return out;
    });

    const cards = await loadHomepageTrendingCards(
      new Date(Date.UTC(2026, 8, 24)),
    );
    expect(cards.length).toBeGreaterThan(1);
    expect(cards.every((c) => c.avgWindSpeedKts >= 10)).toBe(true);
    const stars = cards.map((c) => c.windValueStars);
    expect(new Set(stars).size).toBeGreaterThan(1);
    expect(stars.every((s) => s === 4.4)).toBe(false);
  });

  it("serves last-good cards when a later L2 read returns no forecasts", async () => {
    vi.useFakeTimers();
    const today = new Date(Date.UTC(2026, 8, 24, 12, 0, 0));
    vi.setSystemTime(today);

    vi.mocked(fetchCachedWindForecasts).mockImplementation(async (spots) => {
      const out = new Map<string, HourlyWind[]>();
      for (const s of spots) out.set(s.id, daytime("2026-09-24", 22));
      return out;
    });

    const first = await loadHomepageTrendingCards(today);
    expect(first.length).toBeGreaterThan(0);

    vi.setSystemTime(today.getTime() + 31 * 60 * 1000);
    vi.mocked(fetchCachedWindForecasts).mockResolvedValue(new Map());

    const second = await loadHomepageTrendingCards(
      new Date(Date.UTC(2026, 8, 24, 12, 31, 0)),
    );
    expect(second.length).toBeGreaterThan(0);
    expect(second.map((c) => c.spotId)).toEqual(first.map((c) => c.spotId));
  });

  it("serves snapshot fixtures in development when L2 is empty", async () => {
    vi.stubEnv("NODE_ENV", "development");
    vi.mocked(fetchCachedWindForecasts).mockResolvedValue(new Map());

    const cards = await loadHomepageTrendingCards(
      new Date(Date.UTC(2026, 9, 29)),
    );
    expect(cards.length).toBeGreaterThan(0);
    expect(cards.every((c) => c.avgWindSpeedKts >= 10)).toBe(true);
    vi.unstubAllEnvs();
  });
});
