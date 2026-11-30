import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";
import type { HourlyWind } from "@/types";
import { TRENDING_COUNT } from "@/lib/trending-window";

type ServeResult = {
  forecasts: Map<string, HourlyWind[]>;
  needsRefresh: string[];
  incomplete?: boolean;
};

const readServe = vi.hoisted(() =>
  vi.fn(async (_ids?: string[]): Promise<ServeResult> => ({
    forecasts: new Map(),
    needsRefresh: [],
  })),
);

vi.mock("@/lib/wind-cache", () => ({
  readWindForecastsForServe: (ids: string[]) => readServe(ids),
}));

const readWarm = vi.hoisted(() =>
  vi.fn(async (_opts?: { maxStaleMs?: number }): Promise<unknown> => null),
);
vi.mock("@/lib/trending-warm-cache", async () => {
  const actual = await vi.importActual<typeof import("./trending-warm-cache")>(
    "./trending-warm-cache",
  );
  return {
    ...actual,
    readTrendingWarmBundle: (opts?: { maxStaleMs?: number }) => readWarm(opts),
  };
});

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

import {
  clearHomepageTrendingWindCache,
  loadHomepageTrendingCards,
  looksLikeReadFailure,
} from "./homepage-trending";

function daytime(date: string, speed: number): HourlyWind[] {
  return Array.from({ length: 11 }, (_, i) => ({
    time: `${date}T${String(8 + i).padStart(2, "0")}:00`,
    windSpeedKts: speed,
    windDirectionDeg: 90,
    gustSpeedKts: speed + 2,
  }));
}

describe("looksLikeReadFailure", () => {
  it("treats empty and incomplete serves as failures", () => {
    expect(looksLikeReadFailure(100, 0)).toBe(true);
    expect(looksLikeReadFailure(100, 80, true)).toBe(true);
    expect(looksLikeReadFailure(100, 80)).toBe(false);
    expect(looksLikeReadFailure(100, 2)).toBe(true);
  });
});

describe("loadHomepageTrendingCards", () => {
  beforeEach(() => {
    clearHomepageTrendingWindCache();
    readServe.mockReset();
    readServe.mockResolvedValue({ forecasts: new Map(), needsRefresh: [] });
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
    expect(readServe).not.toHaveBeenCalled();
  });

  it("keeps only live spots at ≥10 kt today and does not backfill 8 kt cards", async () => {
    readServe.mockImplementation(async (ids: string[] = []) => {
      const out = new Map<string, HourlyWind[]>();
      ids.forEach((id, i) => {
        out.set(id, daytime("2026-09-24", i === 0 ? 26 : 8));
      });
      return { forecasts: out, needsRefresh: [] };
    });

    const cards = await loadHomepageTrendingCards(
      new Date(Date.UTC(2026, 8, 24)),
    );
    expect(readServe).toHaveBeenCalled();
    expect(cards.length).toBeGreaterThanOrEqual(1);
    expect(cards.length).toBeLessThanOrEqual(TRENDING_COUNT);
    expect(cards.every((c) => c.avgWindSpeedKts >= 10)).toBe(true);
    expect(cards.some((c) => c.avgWindSpeedKts === 8)).toBe(false);
  });

  it("returns no cards when nothing live is at 10 kt (no climatology dummy)", async () => {
    readServe.mockImplementation(async (ids: string[] = []) => {
      const out = new Map<string, HourlyWind[]>();
      for (const id of ids) out.set(id, daytime("2026-09-24", 8));
      return { forecasts: out, needsRefresh: [] };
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
    readServe.mockImplementation(async (ids: string[] = []) => {
      cacheReads += 1;
      const out = new Map<string, HourlyWind[]>();
      for (const id of ids) out.set(id, daytime("2026-09-24", 8));
      return { forecasts: out, needsRefresh: [] };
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
    readServe.mockImplementation(async (ids: string[] = []) => {
      const out = new Map<string, HourlyWind[]>();
      for (const id of ids) {
        out.set(id, daytime("2026-09-24", id === "tarifa" ? 28 : 8));
      }
      return { forecasts: out, needsRefresh: [] };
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
    readServe.mockImplementation(async (ids: string[] = []) => {
      const out = new Map<string, HourlyWind[]>();
      ids.forEach((id) => {
        if (!speeds.has(id)) {
          speeds.set(id, speeds.size < 3 ? 26 : speeds.size < 6 ? 18 : 12);
        }
        out.set(id, daytime("2026-09-24", speeds.get(id)!));
      });
      return { forecasts: out, needsRefresh: [] };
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

    readServe.mockImplementation(async (ids: string[] = []) => {
      const out = new Map<string, HourlyWind[]>();
      for (const id of ids) out.set(id, daytime("2026-09-24", 22));
      return { forecasts: out, needsRefresh: [] };
    });

    const first = await loadHomepageTrendingCards(today);
    expect(first.length).toBeGreaterThan(0);

    vi.setSystemTime(today.getTime() + 31 * 60 * 1000);
    readServe.mockResolvedValue({ forecasts: new Map(), needsRefresh: [] });

    const second = await loadHomepageTrendingCards(
      new Date(Date.UTC(2026, 8, 24, 12, 31, 0)),
    );
    expect(second.length).toBeGreaterThan(0);
    expect(second.map((c) => c.spotId)).toEqual(first.map((c) => c.spotId));
  });

  it("serves stale warm when L2 is empty and process last-good is cold", async () => {
    readWarm
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({
        kind: "trending_bundle_v1",
        computedAt: Date.now() - 2 * 60 * 60 * 1000,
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
    readServe.mockResolvedValue({
      forecasts: new Map(),
      needsRefresh: [],
      incomplete: true,
    });

    const cards = await loadHomepageTrendingCards(
      new Date(Date.UTC(2026, 8, 24)),
    );
    expect(cards).toHaveLength(1);
    expect(cards[0].spotId).toBe("tarifa");
    expect(readWarm).toHaveBeenCalledTimes(2);
    expect(readWarm.mock.calls[1]?.[0]).toEqual(
      expect.objectContaining({ maxStaleMs: expect.any(Number) }),
    );
  });

  it("serves snapshot fixtures in development when L2 is empty", async () => {
    vi.stubEnv("NODE_ENV", "development");
    readServe.mockResolvedValue({ forecasts: new Map(), needsRefresh: [] });

    const cards = await loadHomepageTrendingCards(
      new Date(Date.UTC(2026, 9, 29)),
    );
    expect(cards.length).toBeGreaterThan(0);
    expect(cards.every((c) => c.avgWindSpeedKts >= 10)).toBe(true);
    vi.unstubAllEnvs();
  });
});
