import { describe, expect, it } from "vitest";
import { KITING_DAY_HOURS, climatologyRideablePct } from "@/lib/climatology-pct";

describe("climatologyRideablePct", () => {
  it("matches Wind by Month for Isabela / Cayo Santa Lucia January", () => {
    // spots-data.ts kiteableHoursByMonth[0]
    expect(climatologyRideablePct(8.36)).toBe(84);
    expect(climatologyRideablePct(8.34)).toBe(83);
  });

  it("uses a 10-hour kiting day (not the live 8h riding day)", () => {
    expect(KITING_DAY_HOURS).toBe(10);
    expect(climatologyRideablePct(8)).toBe(80);
    expect(climatologyRideablePct(10)).toBe(100);
    expect(climatologyRideablePct(12)).toBe(100);
  });

  it("returns 0 for missing or non-positive hours", () => {
    expect(climatologyRideablePct(0)).toBe(0);
    expect(climatologyRideablePct(-1)).toBe(0);
    expect(climatologyRideablePct(Number.NaN)).toBe(0);
  });
});
