import { afterEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const consumeRateLimit = vi.fn();
const fetchAllWindForecasts = vi.fn();

vi.mock("@/lib/durable-rate-limit", () => ({
  consumeRateLimit: (...args: unknown[]) => consumeRateLimit(...args),
}));

vi.mock("@/lib/wind-api", () => ({
  fetchAllWindForecasts: (...args: unknown[]) => fetchAllWindForecasts(...args),
}));

vi.mock("@/lib/spots-db", () => ({
  getSpotsByIds: vi.fn((ids: string[]) => ids.filter(id => id === "tarifa").map(id => ({ id }))),
}));

import { GET } from "@/app/api/wind/route";

describe("GET /api/wind", () => {
  afterEach(() => {
    consumeRateLimit.mockReset();
    fetchAllWindForecasts.mockReset();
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
