import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { KiteSpot } from "@/types";

const upsertBatch = vi.hoisted(() => vi.fn(async () => {}));
const serveRead = vi.hoisted(() =>
  vi.fn(async (spotIds: string[]) => ({
    forecasts: new Map<string, import("@/types").HourlyWind[]>(),
    needsRefresh: [...spotIds],
  })),
);

vi.mock("@/lib/wind-cache", () => ({
  getCachedWindForecasts: vi.fn(async () => new Map()),
  getStaleWindForecasts: vi.fn(async () => new Map()),
  readWindForecastsForServe: serveRead,
  upsertWindForecastsBatch: upsertBatch,
  resetWindCacheBackoffForTests: vi.fn(),
  isWindCacheInBackoff: vi.fn(() => false),
  WIND_DB_TIMEOUT_MS: 2500,
}));

import {
  fetchCachedWindForecasts,
  resetWindRefreshStateForTests,
  SPOT_REFRESH_CONCURRENCY,
} from "@/lib/wind-api";

const spot = {
  id: "render-guard-spot",
  name: "Guard",
  lat: 36,
  lon: -5,
} as KiteSpot;

const time = `${new Date().toISOString().slice(0, 10)}T12:00`;

describe("render-path wind guard", () => {
  beforeEach(() => {
    resetWindRefreshStateForTests();
    upsertBatch.mockClear();
    serveRead.mockReset();
    serveRead.mockImplementation(async (spotIds: string[]) => ({
      forecasts: new Map(),
      needsRefresh: [...spotIds],
    }));
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it("N concurrent stale-cache renders trigger at most one L2 write per spot", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: URL | string) => {
        const url = new URL(input);
        if (url.hostname === "marine-api.open-meteo.com") {
          return Response.json({ hourly: { time: [] } });
        }
        await new Promise((r) => setTimeout(r, 30));
        return Response.json({
          hourly: {
            time: [time],
            wind_speed_10m: [20],
            wind_gusts_10m: [22],
            wind_direction_10m: [90],
          },
        });
      }),
    );

    await Promise.all(
      Array.from({ length: 12 }, () =>
        fetchCachedWindForecasts([spot], { maxBackgroundRefreshes: 1 }),
      ),
    );

    // Allow background tasks to settle.
    await new Promise((r) => setTimeout(r, 200));
    expect(upsertBatch).toHaveBeenCalledTimes(1);
  });

  it("caps concurrent spot refreshes per instance", async () => {
    vi.useFakeTimers();
    let inFlight = 0;
    let maxInFlight = 0;

    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        inFlight += 1;
        maxInFlight = Math.max(maxInFlight, inFlight);
        await new Promise((r) => setTimeout(r, 100));
        inFlight -= 1;
        return Response.json({
          hourly: {
            time: [time],
            wind_speed_10m: [20],
            wind_gusts_10m: [22],
            wind_direction_10m: [90],
          },
        });
      }),
    );

    const spots = Array.from({ length: 8 }, (_, i) => ({
      id: `cap-spot-${i}`,
      name: `Cap ${i}`,
      lat: 36 + i * 0.01,
      lon: -5,
    })) as KiteSpot[];

    serveRead.mockImplementation(async (spotIds: string[]) => ({
      forecasts: new Map(),
      needsRefresh: [...spotIds],
    }));

    fetchCachedWindForecasts(spots, { maxBackgroundRefreshes: spots.length });
    await vi.advanceTimersByTimeAsync(500);
    // Each spot refresh runs wind + marine fetches in parallel.
    expect(maxInFlight).toBeLessThanOrEqual(SPOT_REFRESH_CONCURRENCY * 2);
    expect(maxInFlight).toBeGreaterThan(SPOT_REFRESH_CONCURRENCY);
  });

  it("does not schedule background refresh when maxBackgroundRefreshes is 0", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        Response.json({
          hourly: {
            time: [time],
            wind_speed_10m: [20],
            wind_gusts_10m: [22],
            wind_direction_10m: [90],
          },
        }),
      ),
    );

    await fetchCachedWindForecasts([spot], {
      backgroundRefresh: true,
      maxBackgroundRefreshes: 0,
    });
    await new Promise((r) => setTimeout(r, 50));
    expect(upsertBatch).not.toHaveBeenCalled();
  });
});
