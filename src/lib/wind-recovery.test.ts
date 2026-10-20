import { afterEach, describe, expect, it, vi } from "vitest";
import type { KiteSpot } from "@/types";
vi.mock("@/lib/wind-cache", () => ({
  getCachedWindForecasts: async () => new Map(),
  getStaleWindForecasts: async () => new Map(),
  readWindForecastsForServe: async () => ({ forecasts: new Map(), needsRefresh: ["recovery-test"] }),
  upsertWindForecastsBatch: async () => {},
}));
describe("wind recovery after a cache-only miss", () => {
  afterEach(() => { vi.unstubAllGlobals(); vi.resetModules(); });
  it("fetches upstream immediately instead of caching an empty SSR read", async () => {
    const time = new Date().toISOString().slice(0, 10) + "T12:00";
    const fetch = vi.fn(async () => Response.json({ hourly: { time: [time], wind_speed_10m: [20], wind_gusts_10m: [23], wind_direction_10m: [180] } }));
    vi.stubGlobal("fetch", fetch);
    const { fetchAllWindForecasts, fetchCachedWindForecasts } = await import("./wind-api");
    const spots = [{ id: "recovery-test", name: "Recovery", lat: 40, lon: 0 }] as KiteSpot[];
    expect((await fetchCachedWindForecasts(spots)).size).toBe(0);
    expect((await fetchAllWindForecasts(spots)).get("recovery-test")?.length).toBe(1);
    expect(fetch).toHaveBeenCalled();
  });
});
