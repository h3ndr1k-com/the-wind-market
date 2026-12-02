import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const consumeRateLimit = vi.fn();
const fetchAllWindForecasts = vi.fn();
const peekWindForecastsL1 = vi.fn();
const readServeableWindForecasts = vi.fn();
const refreshOneSpotForecast = vi.fn();
const rememberWindForecastsL1 = vi.fn();

vi.mock("@/lib/durable-rate-limit", () => ({
  consumeRateLimit: (...args: unknown[]) => consumeRateLimit(...args),
}));

vi.mock("@/lib/wind-api", () => ({
  fetchAllWindForecasts: (...args: unknown[]) => fetchAllWindForecasts(...args),
  peekWindForecastsL1: (...args: unknown[]) => peekWindForecastsL1(...args),
  readServeableWindForecasts: (...args: unknown[]) => readServeableWindForecasts(...args),
  refreshOneSpotForecast: (...args: unknown[]) => refreshOneSpotForecast(...args),
  rememberWindForecastsL1: (...args: unknown[]) => rememberWindForecastsL1(...args),
}));

vi.mock("@/lib/spots-db", () => ({
  getSpotsByIds: vi.fn((ids: string[]) => ids.filter(id => id === "tarifa").map(id => ({ id }))),
}));

import { GET } from "@/app/api/wind/route";

const HOUR = {
  time: "2026-10-20T12:00",
  windSpeedKts: 20,
  gustSpeedKts: 22,
  windDirectionDeg: 90,
  isDay: true,
};

describe("GET /api/wind", () => {
  beforeEach(() => {
    peekWindForecastsL1.mockReturnValue(null);
    readServeableWindForecasts.mockResolvedValue({ forecasts: new Map(), stale: [] });
    refreshOneSpotForecast.mockResolvedValue([]);
  });
  afterEach(() => {
    consumeRateLimit.mockReset();
    fetchAllWindForecasts.mockReset();
    peekWindForecastsL1.mockReset();
    readServeableWindForecasts.mockReset();
    refreshOneSpotForecast.mockReset();
    rememberWindForecastsL1.mockReset();
  });

  it("serves an L1 hit without the rate-limit RPC or any fetch", async () => {
    peekWindForecastsL1.mockReturnValue(new Map([["tarifa", [HOUR]]]));
    const res = await GET(new NextRequest("http://localhost/api/wind?spotIds=tarifa"));
    expect(res.status).toBe(200);
    expect(consumeRateLimit).not.toHaveBeenCalled();
    expect(readServeableWindForecasts).not.toHaveBeenCalled();
    expect(fetchAllWindForecasts).not.toHaveBeenCalled();
    expect(res.headers.get("Cache-Control")).toContain("s-maxage=1800");
  });

  it("serves recent stale L2 at once, refreshes after, and keeps the TTL short", async () => {
    consumeRateLimit.mockResolvedValue({ allowed: true });
    readServeableWindForecasts.mockResolvedValue({
      forecasts: new Map([["tarifa", [HOUR]]]),
      stale: ["tarifa"],
    });
    const res = await GET(new NextRequest("http://localhost/api/wind?spotIds=tarifa"));
    expect(res.status).toBe(200);
    expect(fetchAllWindForecasts).not.toHaveBeenCalled();
    expect(res.headers.get("Cache-Control")).toBe("public, max-age=120");
    await vi.waitFor(() => expect(refreshOneSpotForecast).toHaveBeenCalledTimes(1));
    expect(rememberWindForecastsL1).not.toHaveBeenCalled();
  });

  it("fresh L2 skips Open-Meteo and is CDN-cacheable", async () => {
    consumeRateLimit.mockResolvedValue({ allowed: true });
    readServeableWindForecasts.mockResolvedValue({
      forecasts: new Map([["tarifa", [HOUR]]]),
      stale: [],
    });
    const res = await GET(new NextRequest("http://localhost/api/wind?spotIds=tarifa"));
    expect(fetchAllWindForecasts).not.toHaveBeenCalled();
    expect(res.headers.get("Cache-Control")).toBe(
      "public, max-age=1800, s-maxage=1800, stale-while-revalidate=1800",
    );
    expect(rememberWindForecastsL1).toHaveBeenCalledTimes(1);
  });

  it("keeps seaTempC for the Water tile", async () => {
    consumeRateLimit.mockResolvedValue({ allowed: true });
    fetchAllWindForecasts.mockResolvedValue(
      new Map([["tarifa", [{ ...HOUR, seaTempC: 17.4, temperatureC: 20 }]]]),
    );
    const body = await (await GET(new NextRequest("http://localhost/api/wind?spotIds=tarifa"))).json();
    expect(body.forecasts.tarifa[0].seaTempC).toBe(17.4);
    expect(body.forecasts.tarifa[0].temperatureC).toBeUndefined();
  });

  it("preserves daylight flags including night through the compact response", async () => {
    consumeRateLimit.mockResolvedValue({ allowed: true });
    fetchAllWindForecasts.mockResolvedValue(new Map([["tarifa", [
      { time: "2026-10-17T06:00", windSpeedKts: 20, windDirectionDeg: 90, gustSpeedKts: 22, isDay: false },
      { time: "2026-10-17T12:00", windSpeedKts: 20, windDirectionDeg: 90, gustSpeedKts: 22, isDay: true },
    ]]]));
    const response = await GET(new NextRequest("http://localhost/api/wind?spotIds=tarifa"));
    const body = await response.json();
    expect(body.forecasts.tarifa.map((hour: { isDay: boolean }) => hour.isDay)).toEqual([false, true]);
  });

  it("rate-limits before any forecast fan-out", async () => {
    consumeRateLimit.mockResolvedValue({
      allowed: false,
      count: 99,
      retryAfterSec: 12,
      backend: "memory",
    });
    fetchAllWindForecasts.mockImplementation(async () => {
      throw new Error("must not fetch wind when rate limited");
    });

    const res = await GET(
      new NextRequest("http://localhost/api/wind?spotIds=tarifa"),
    );
    expect(res.status).toBe(429);
    expect(fetchAllWindForecasts).not.toHaveBeenCalled();
  });
  it("rejects unknown spots without fetching and deduplicates requested IDs", async () => {
    consumeRateLimit.mockResolvedValue({ allowed: true });
    const res = await GET(new NextRequest("http://localhost/api/wind?spotIds=unknown"));
    expect(res.status).toBe(400);
    expect(fetchAllWindForecasts).not.toHaveBeenCalled();
    fetchAllWindForecasts.mockResolvedValue(new Map([["tarifa", [{ time: "2026-10-20T12:00", windSpeedKts: 20, gustSpeedKts: 22, windDirectionDeg: 90 }]]]));
    const deduped = await GET(new NextRequest("http://localhost/api/wind?spotIds=tarifa,tarifa"));
    expect(deduped.status).toBe(200);
    expect(fetchAllWindForecasts.mock.calls[0][0]).toHaveLength(1);
  });

});
