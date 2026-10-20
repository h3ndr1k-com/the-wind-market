import { afterEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
const send = vi.fn(async () => ({ ok: true }));
vi.mock("@/lib/alerts", () => ({ listAlertsDue: async () => [{ id: "alert", userId: "owner", spotId: "tarifa", email: "owner@example.test", origin: "YUL", destination: "AGP", departDate: "2099-01-01", returnDate: "2099-01-08", minWindValueStars: 0, priceThresholdUsd: null }], snoozeAlert: async () => {} }));
vi.mock("@/lib/spots-db", () => ({ getSpotBySlug: async () => ({ id: "tarifa", name: "Tarifa", country: "Spain" }) }));
vi.mock("@/lib/wind-api", () => ({ fetchAllWindForecasts: async () => new Map([["tarifa", [{ time: "2026-10-20T12:00", windSpeedKts: 20, gustSpeedKts: 22, windDirectionDeg: 180, isDay: true }]]]) }));
vi.mock("@/lib/email", () => ({ sendEmail: (...args: unknown[]) => send(...args as []), renderAlertEmail: () => ({ subject: "test", html: "test", text: "test" }) }));
import { GET } from "./route";
describe("alert forecast window", () => {
  afterEach(() => vi.unstubAllEnvs());
  it("does not notify on today's wind for a trip outside the forecast window", async () => {
    vi.stubEnv("CRON_SECRET", "fixture");
    const res = await GET(new NextRequest("http://localhost/api/alerts/check", { headers: { authorization: "Bearer fixture" } }));
    expect((await res.json()).fired).toBe(0);
    expect(send).not.toHaveBeenCalled();
  });
});
