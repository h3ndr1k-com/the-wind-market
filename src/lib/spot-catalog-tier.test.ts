import { describe, it, expect } from "vitest";
import type { KiteSpot } from "@/types";
import { getCatalogTier, isTierASpot } from "./spot-catalog-tier";
import { YUL_DRIVE_FROM_SPOT_IDS } from "./fly-to-spots";

const base = (overrides: Partial<KiteSpot>): KiteSpot =>
  ({
    id: "test",
    locationSlug: "test",
    name: "Test",
    country: "Test",
    lat: 0,
    lon: 0,
    conditions: ["flat"],
    skillLevels: ["beginner"],
    bestMonths: [6],
    nearestAirport: "YUL",
    ...overrides,
  }) as KiteSpot;

describe("getCatalogTier", () => {
  it("respects explicit catalogTier", () => {
    expect(getCatalogTier(base({ catalogTier: "C" }))).toBe("C");
  });

  it("marks YUL drive-from lake spots as Tier B", () => {
    const id = [...YUL_DRIVE_FROM_SPOT_IDS][0];
    expect(getCatalogTier(base({ id, catalogTier: undefined }))).toBe("B");
  });

  it("marks fly-to spots with IATA as Tier A", () => {
    expect(
      isTierASpot(
        base({ id: "tarifa", nearestAirport: "XRY", destinationId: "xry" }),
      ),
    ).toBe(true);
  });

  it("demotes paused-country fly-to spots to Tier B", () => {
    expect(
      getCatalogTier(
        base({
          id: "varadero",
          country: "Cuba",
          nearestAirport: "VRA",
          destinationId: "vra",
        }),
      ),
    ).toBe("B");
  });

  it("marks missing airport as Tier C", () => {
    expect(getCatalogTier(base({ nearestAirport: "" }))).toBe("C");
  });
});
