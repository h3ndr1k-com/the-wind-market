import { describe, expect, it } from "vitest";
import { parseWindResponse, validWindForecast } from "./wind-validation";
import type { OpenMeteoResponse } from "@/types";
const payload = (overrides: object = {}) => ({ hourly: { time: ["2026-10-20T12:00", "2026-10-20T13:00"], wind_speed_10m: [18, 20], wind_gusts_10m: [23, 25], wind_direction_10m: [180, 190], is_day: [1, 1], ...overrides } }) as OpenMeteoResponse;
describe("wind payload validation", () => {
  it("preserves true calm conditions", () => {
    expect(parseWindResponse(payload({ wind_speed_10m: [0, 0] }))[0].windSpeedKts).toBe(0);
  });
  it.each([
    { wind_speed_10m: [18, null] }, { wind_gusts_10m: [23] },
    { wind_direction_10m: [180, NaN] }, { wind_speed_10m: [18, -1] },
    { time: [] }, { wind_direction_10m: [180, 361] },
  ])("rejects partial or invalid models: %j", overrides => {
    expect(() => parseWindResponse(payload(overrides))).toThrow();
  });
  it("rejects corrupt cached data but accepts valid parsed data", () => {
    expect(validWindForecast([{ time: "bad", windSpeedKts: null }])).toBe(false);
    expect(validWindForecast(parseWindResponse(payload()))).toBe(true);
  });
});
