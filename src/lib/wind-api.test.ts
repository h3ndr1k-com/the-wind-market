import { afterEach, describe, expect, it, vi } from "vitest";
import type { KiteSpot } from "@/types";

const cacheWrite = vi.hoisted(() => vi.fn(async () => {}));
vi.mock("@/lib/wind-cache", () => ({
  getCachedWindForecasts: vi.fn(async () => new Map()),
  getStaleWindForecasts: vi.fn(async () => new Map()),
  upsertWindForecastsBatch: cacheWrite,
}));

import {
  classifyOpenMeteoLimit,
  fetchAllWindForecasts,
  fetchSpotForecastShared,
  resetWindRefreshStateForTests,
} from "@/lib/wind-api";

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

describe("concurrent cold fetches", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
    cacheWrite.mockClear();
  });

  it("dedupes Open-Meteo per spot across overlapping spot sets and writes each row once", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-10-17T12:00:00Z"));
    const forecastCalls: string[] = [];
    vi.stubGlobal("fetch", vi.fn(async (input: URL | string) => {
      const url = new URL(input);
      if (url.hostname === "marine-api.open-meteo.com") {
        return new Response(JSON.stringify({ hourly: { time: [] } }));
      }
      forecastCalls.push(url.searchParams.get("latitude") ?? "");
      await new Promise((r) => setTimeout(r, 20));
      return new Response(JSON.stringify({ hourly: {
        time: ["2026-10-17T12:00"],
        wind_speed_10m: [20],
        wind_direction_10m: [90],
        wind_gusts_10m: [22],
        is_day: [1],
      } }));
    }));
    const shared = { id: "dedupe-shared", name: "Shared", lat: 10, lon: 1 } as KiteSpot;
    const a = { id: "dedupe-a", name: "A", lat: 20, lon: 1 } as KiteSpot;
    const b = { id: "dedupe-b", name: "B", lat: 30, lon: 1 } as KiteSpot;

    const [r1, r2] = await Promise.all([
      fetchAllWindForecasts([shared, a]),
      fetchAllWindForecasts([shared, b]),
    ]);

    expect(r1.get(shared.id)?.length).toBe(1);
    expect(r2.get(shared.id)?.length).toBe(1);
    expect(forecastCalls.filter((lat) => lat === "10")).toHaveLength(1);
    const writtenIds = cacheWrite.mock.calls.flatMap((c) =>
      (c as unknown as [Array<{ spotId: string }>])[0].map((r) => r.spotId),
    );
    expect(writtenIds.filter((id) => id === shared.id)).toHaveLength(1);
    expect(writtenIds.sort()).toEqual([a.id, b.id, shared.id].sort());
  });
});

describe("Open-Meteo 429 handling", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
    cacheWrite.mockClear();
    resetWindRefreshStateForTests();
  });

  it("classifies the 429 reason into minute/hour/day", () => {
    expect(classifyOpenMeteoLimit("Minutely API request limit exceeded. Please try again in one minute.")).toBe("minute");
    expect(classifyOpenMeteoLimit("Hourly API request limit exceeded. Please try again in the next hour.")).toBe("hour");
    expect(classifyOpenMeteoLimit("Daily API request limit exceeded. Please try again tomorrow.")).toBe("day");
    expect(classifyOpenMeteoLimit("")).toBe("minute");
  });

  it("reports the scope and does not spend a best_match fallback call on a 429", async () => {
    const forecastCalls: string[] = [];
    vi.stubGlobal("fetch", vi.fn(async (input: URL | string) => {
      const url = new URL(input);
      if (url.hostname === "marine-api.open-meteo.com") {
        return new Response(JSON.stringify({ hourly: { time: [] } }));
      }
      forecastCalls.push(url.searchParams.get("models") ?? "best_match");
      return new Response(JSON.stringify({ error: true, reason: "Hourly API request limit exceeded." }), { status: 429 });
    }));
    const spot = { id: "rl-forecast", name: "RL", lat: 36, lon: -5 } as KiteSpot;
    const res = await fetchSpotForecastShared(spot);
    expect(res).toMatchObject({ hourly: [], rateLimited: "hour", owner: true });
    expect(forecastCalls).toHaveLength(1);
  });

  it("keeps wind when marine is rate limited and stops asking marine for a while", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-10-17T12:00:00Z"));
    let marineCalls = 0;
    vi.stubGlobal("fetch", vi.fn(async (input: URL | string) => {
      const url = new URL(input);
      if (url.hostname === "marine-api.open-meteo.com") {
        marineCalls += 1;
        return new Response(JSON.stringify({ error: true, reason: "Minutely API request limit exceeded." }), { status: 429 });
      }
      return new Response(JSON.stringify({ hourly: {
        time: ["2026-10-17T12:00"],
        wind_speed_10m: [20],
        wind_direction_10m: [90],
        wind_gusts_10m: [22],
        is_day: [1],
      } }));
    }));
    const a = await fetchSpotForecastShared({ id: "rl-marine-a", name: "A", lat: 36, lon: -5 } as KiteSpot);
    const b = await fetchSpotForecastShared({ id: "rl-marine-b", name: "B", lat: 37, lon: -5 } as KiteSpot);
    expect(a.hourly).toHaveLength(1);
    expect(b.hourly).toHaveLength(1);
    expect(a.rateLimited).toBeUndefined();
    expect(marineCalls).toBe(1);
  });
});
