import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { TrendingLiveCard } from "./trending-rank";

const maybeSingle = vi.hoisted(() => vi.fn());
const upsert = vi.hoisted(() => vi.fn());
const abortSignals = vi.hoisted(() => [] as AbortSignal[]);

function thenable<T>(result: Promise<T>) {
  const builder = {
    abortSignal(signal: AbortSignal) {
      abortSignals.push(signal);
      return builder;
    },
    then(onfulfilled?: (v: T) => unknown, onrejected?: (e: unknown) => unknown) {
      return result.then(onfulfilled, onrejected);
    },
  };
  return builder;
}

vi.mock("@/lib/supabase/server", () => ({
  createServiceClient: () => ({
    from: () => ({
      select: () => ({
        eq: () => ({
          abortSignal: (signal: AbortSignal) => {
            abortSignals.push(signal);
            return {
              maybeSingle: () => maybeSingle(),
            };
          },
          maybeSingle: () => maybeSingle(),
        }),
      }),
      upsert: (...args: unknown[]) => thenable(upsert(...args)),
    }),
  }),
}));

import {
  TRENDING_WARM_KIND,
  TRENDING_WARM_SPOT_ID,
  isTrendingWarmBundle,
  isTrendingWarmSpotId,
  readTrendingWarmBundle,
  writeTrendingWarmBundle,
} from "./trending-warm-cache";
import { TRENDING_CACHE_TTL_MS } from "./trending-cache";

const sample: TrendingLiveCard = {
  spotId: "tarifa",
  destinationId: "tarifa",
  name: "Tarifa",
  country: "Spain",
  skillLevels: ["intermediate"],
  conditions: ["chop"],
  windValueStars: 4.5,
  avgWindSpeedKts: 22,
  siblingNames: [],
  nearestAirport: "XRY",
  beginnerFriendly: false,
  bestSeasonLabel: "May-Sep",
};

const emptyBySport = {
  kite: [] as TrendingLiveCard[],
  wing: [] as TrendingLiveCard[],
  windsurf: [] as TrendingLiveCard[],
};

describe("trending-warm-cache", () => {
  beforeEach(() => {
    maybeSingle.mockReset();
    upsert.mockReset();
    abortSignals.length = 0;
    upsert.mockResolvedValue({ error: null });
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-09-10T12:00:00Z"));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("recognizes reserved warm spot ids", () => {
    expect(isTrendingWarmSpotId(TRENDING_WARM_SPOT_ID)).toBe(true);
    expect(isTrendingWarmSpotId("tarifa")).toBe(false);
  });

  it("validates bundle shape", () => {
    expect(
      isTrendingWarmBundle({
        kind: TRENDING_WARM_KIND,
        computedAt: Date.now(),
        today: [sample],
        bySport: { kite: [sample], wing: [], windsurf: [] },
      }),
    ).toBe(true);
    expect(isTrendingWarmBundle({ kind: "nope" })).toBe(false);
    expect(isTrendingWarmBundle([{ time: "x" }])).toBe(false);
  });

  it("returns null when row is expired", async () => {
    maybeSingle.mockResolvedValue({
      data: {
        payload: {
          kind: TRENDING_WARM_KIND,
          computedAt: Date.now() - 1000,
          today: [sample],
          bySport: { kite: [sample], wing: [], windsurf: [] },
        },
        expires_at: new Date(Date.now() - 1000).toISOString(),
      },
      error: null,
    });
    expect(await readTrendingWarmBundle()).toBeNull();
    expect(abortSignals.length).toBe(1);
  });

  it("returns expired row when maxStaleMs still covers it", async () => {
    const payload = {
      kind: TRENDING_WARM_KIND,
      computedAt: Date.now() - 2 * 60 * 60 * 1000,
      today: [sample],
      bySport: { kite: [sample], wing: [], windsurf: [] },
    };
    maybeSingle.mockResolvedValue({
      data: {
        payload,
        expires_at: new Date(Date.now() - 60 * 60 * 1000).toISOString(),
      },
      error: null,
    });
    expect(await readTrendingWarmBundle({ maxStaleMs: 48 * 60 * 60 * 1000 })).toEqual(
      payload,
    );
    expect(await readTrendingWarmBundle({ maxStaleMs: 30 * 60 * 1000 })).toBeNull();
  });

  it("returns bundle when fresh", async () => {
    const payload = {
      kind: TRENDING_WARM_KIND,
      computedAt: Date.now(),
      today: [sample],
      bySport: { kite: [sample], wing: [], windsurf: [] },
    };
    maybeSingle.mockResolvedValue({
      data: {
        payload,
        expires_at: new Date(Date.now() + TRENDING_CACHE_TTL_MS).toISOString(),
      },
      error: null,
    });
    expect(await readTrendingWarmBundle()).toEqual(payload);
    expect(abortSignals.length).toBe(1);
  });

  it("skips write when all lists are empty", async () => {
    const ok = await writeTrendingWarmBundle({
      computedAt: Date.now(),
      today: [],
      bySport: emptyBySport,
    });
    expect(ok).toBe(false);
    expect(upsert).not.toHaveBeenCalled();
  });

  it("upserts reserved spot_id with TTL", async () => {
    const ok = await writeTrendingWarmBundle({
      computedAt: Date.now(),
      today: [sample],
      bySport: { kite: [sample], wing: [], windsurf: [] },
    });
    expect(ok).toBe(true);
    expect(upsert).toHaveBeenCalledTimes(1);
    expect(abortSignals.length).toBe(1);
    const [row, opts] = upsert.mock.calls[0] as [
      {
        spot_id: string;
        payload: { kind: string; today: TrendingLiveCard[] };
        expires_at: string;
      },
      { onConflict: string },
    ];
    expect(row.spot_id).toBe(TRENDING_WARM_SPOT_ID);
    expect(row.payload.kind).toBe(TRENDING_WARM_KIND);
    expect(row.payload.today).toEqual([sample]);
    expect(opts).toEqual({ onConflict: "spot_id" });
    const expiresAt = new Date(row.expires_at).getTime();
    expect(expiresAt - Date.now()).toBe(TRENDING_CACHE_TTL_MS);
  });
});
