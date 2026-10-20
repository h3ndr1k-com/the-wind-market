import { afterEach, describe, expect, it, vi } from "vitest";
import type { KiteSpot } from "@/types";

const cacheWrite = vi.hoisted(() => vi.fn(async () => {}));
vi.mock("@/lib/wind-cache", () => ({
  getCachedWindForecasts: vi.fn(async () => new Map()),
  getStaleWindForecasts: vi.fn(async () => new Map()),
  upsertWindForecastsBatch: cacheWrite,
}));

import { fetchAllWindForecasts } from "@/lib/wind-api";

describe("wind daylight ingestion", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
    cacheWrite.mockClear();
  });

  it("requests is_day and preserves day, night and unavailable metadata through cache writes", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-10-17T12:00:00Z"));
    const fetchMock = vi.fn(async (input: URL | string) => {
      const url = new URL(input);
      if (url.hostname === "marine-api.open-meteo.com") {
        return new Response(JSON.stringify({ hourly: { time: [] } }));
      }
      expect(url.searchParams.get("hourly")?.split(",")).toContain("is_day");
      expect(url.searchParams.get("timezone")).toBe("auto");
      return new Response(JSON.stringify({ hourly: {
        time: ["2026-10-17T06:00", "2026-10-17T12:00", "2026-10-17T18:00"],
        wind_speed_10m: [20, 20, 20],
        wind_direction_10m: [90, 90, 90],
        wind_gusts_10m: [22, 22, 22],
        is_day: [0, 1, null],
      } }));
    });
    vi.stubGlobal("fetch", fetchMock);
    const spot = { id: "daylight-ingestion", name: "Daylight", lat: 36, lon: -5 } as KiteSpot;
    const result = await fetchAllWindForecasts([spot]);
    expect(result.get(spot.id)?.map((hour) => hour.isDay)).toEqual([false, true, undefined]);
    expect(cacheWrite).toHaveBeenCalledWith([
      { spotId: spot.id, hourly: result.get(spot.id) },
    ]);
  });
});
