import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";
import type { HourlyWind } from "@/types";
import { TRENDING_COUNT } from "@/lib/trending-window";

vi.mock("@/lib/wind-api", () => ({
  fetchAllWindForecasts: vi.fn(),
  fetchCachedWindForecasts: vi.fn(),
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
    vi.mocked(fetchAllWindForecasts).mockReset();
    vi.mocked(fetchCachedWindForecasts).mockReset();
    vi.mocked(fetchCachedWindForecasts).mockResolvedValue(new Map());
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("keeps only live spots at ≥10 kt today and does not backfill 8 kt cards", async () => {
    let calls = 0;
    vi.mocked(fetchAllWindForecasts).mockImplementation(async (spots) => {
      calls += 1;
      const out = new Map<string, HourlyWind[]>();
      spots.forEach((s, i) => {
        out.set(s.id, daytime("2026-09-24", i === 0 && calls === 1 ? 26 : 8));
      });
      return out;
    });

    const cards = await loadHomepageTrendingCards(
      new Date(Date.UTC(2026, 8, 24)),
    );
    expect(fetchCachedWindForecasts).toHaveBeenCalled();
    expect(cards.length).toBeGreaterThanOrEqual(1);
    expect(cards.length).toBeLessThanOrEqual(TRENDING_COUNT);
    expect(cards.every((c) => c.avgWindSpeedKts >= 10)).toBe(true);
    expect(cards.some((c) => c.avgWindSpeedKts === 8)).toBe(false);
  });

  it("returns no cards when nothing live is at 10 kt (no climatology dummy)", async () => {
    vi.mocked(fetchAllWindForecasts).mockImplementation(async (spots) => {
      const out = new Map<string, HourlyWind[]>();
      for (const s of spots) out.set(s.id, daytime("2026-09-24", 8));
      return out;
    });

    const cards = await loadHomepageTrendingCards(
      new Date(Date.UTC(2026, 8, 24)),
    );
    expect(cards).toEqual([]);
  });

  it("does not pin an empty memo for the full TTL — re-fetches after short incomplete TTL", async () => {
    vi.useFakeTimers();
    const today = new Date(Date.UTC(2026, 8, 24, 12, 0, 0));
    vi.setSystemTime(today);

    let fetchCalls = 0;
    vi.mocked(fetchAllWindForecasts).mockImplementation(async (spots) => {
      fetchCalls += 1;
      const out = new Map<string, HourlyWind[]>();
      for (const s of spots) out.set(s.id, daytime("2026-09-24", 8));
      return out;
    });

    const first = await loadHomepageTrendingCards(today);
    expect(first).toEqual([]);
    const callsAfterEmpty = fetchCalls;
    expect(callsAfterEmpty).toBeGreaterThan(0);

    // Still within incomplete TTL (~60s): empty memo is served, no re-fetch.
    vi.setSystemTime(today.getTime() + 30_000);
    const withinShortTtl = await loadHomepageTrendingCards(today);
    expect(withinShortTtl).toEqual([]);
    expect(fetchCalls).toBe(callsAfterEmpty);

    // Past incomplete TTL but far under full 30m memo: must re-fetch.
    vi.setSystemTime(today.getTime() + 61_000);
    const afterShortTtl = await loadHomepageTrendingCards(today);
    expect(afterShortTtl).toEqual([]);
    expect(fetchCalls).toBeGreaterThan(callsAfterEmpty);
  });

  it("does not pin a short (<10) row for the full TTL — re-fetches after incomplete TTL", async () => {
    vi.useFakeTimers();
    const today = new Date(Date.UTC(2026, 8, 24, 12, 0, 0));
    vi.setSystemTime(today);

    let fetchCalls = 0;
    vi.mocked(fetchAllWindForecasts).mockImplementation(async (spots) => {
      fetchCalls += 1;
      const out = new Map<string, HourlyWind[]>();
      // Only Tarifa clears the floor worldwide → short incomplete row.
      for (const s of spots) {
        out.set(s.id, daytime("2026-09-24", s.id === "tarifa" ? 22 : 8));
      }
      return out;
    });

    const first = await loadHomepageTrendingCards(today);
    expect(first.some((c) => c.spotId === "tarifa")).toBe(true);
    expect(first.length).toBeGreaterThanOrEqual(1);
    expect(first.length).toBeLessThan(10);
    const callsAfterShort = fetchCalls;

    vi.setSystemTime(today.getTime() + 30_000);
    expect((await loadHomepageTrendingCards(today)).length).toBe(first.length);
    expect(fetchCalls).toBe(callsAfterShort);

    vi.setSystemTime(today.getTime() + 61_000);
    await loadHomepageTrendingCards(today);
    expect(fetchCalls).toBeGreaterThan(callsAfterShort);
  });

  it("returns no cards when live fill times out rather than showing snapshot 4.4★", async () => {
    vi.useFakeTimers();
    vi.mocked(fetchAllWindForecasts).mockImplementation(
      () => new Promise(() => {}),
    );

    const pending = loadHomepageTrendingCards(new Date(Date.UTC(2026, 8, 24)));
    await vi.advanceTimersByTimeAsync(8_000);
    const cards = await pending;
    expect(cards).toEqual([]);
  });

  it("uses worldwide L2 hits, not only the climatology snapshot head", async () => {
    vi.mocked(fetchCachedWindForecasts).mockImplementation(async (spots) => {
      const tarifa = spots.find((s) => s.id === "tarifa");
      expect(tarifa).toBeDefined();
      const out = new Map<string, HourlyWind[]>();
      out.set("tarifa", daytime("2026-09-24", 28));
      return out;
    });
    vi.mocked(fetchAllWindForecasts).mockResolvedValue(new Map());

    const cards = await loadHomepageTrendingCards(
      new Date(Date.UTC(2026, 8, 24)),
    );
    expect(cards.some((c) => c.spotId === "tarifa")).toBe(true);
    expect(cards[0].avgWindSpeedKts).toBe(28);
    expect(cards[0].windValueStars).not.toBe(4.4);
  });

  it("does not clone the same climatology star onto every live card", async () => {
    const speeds = new Map<string, number>();
    vi.mocked(fetchAllWindForecasts).mockImplementation(async (spots) => {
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

  it("keeps scanning the Tier-A poll order when early spots are under 10 kt", async () => {
    vi.mocked(fetchAllWindForecasts).mockImplementation(async (spots) => {
      const out = new Map<string, HourlyWind[]>();
      for (const s of spots) {
        const speed = s.id === "cape-verde-boa-vista" ? 22 : 8;
        out.set(s.id, daytime("2026-09-24", speed));
      }
      return out;
    });

    const cards = await loadHomepageTrendingCards(
      new Date(Date.UTC(2026, 8, 24)),
    );
    expect(cards.some((c) => c.spotId === "cape-verde-boa-vista")).toBe(true);
    expect(cards.every((c) => c.avgWindSpeedKts >= 10)).toBe(true);
  });
});
