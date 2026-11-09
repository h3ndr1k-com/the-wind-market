import { describe, it, expect } from "vitest";
import type { KiteSpot } from "@/types";
import {
  isCountryPaused,
  isRecommendableSpot,
  MANUAL_PAUSED_COUNTRIES,
} from "./paused-countries";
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

describe("paused-countries", () => {
  it("lists Cuba in the manual pause set", () => {
    expect(MANUAL_PAUSED_COUNTRIES.has("Cuba")).toBe(true);
    expect(isCountryPaused("Cuba")).toBe(true);
    expect(isCountryPaused("Dominican Republic")).toBe(false);
  });

  it("rejects Cuba fly-to spots as not recommendable", () => {
    expect(
      isRecommendableSpot(
        base({
          id: "varadero",
          country: "Cuba",
          nearestAirport: "VRA",
          destinationId: "vra",
        }),
      ),
    ).toBe(false);
  });

  it("accepts non-paused world fly-to destinations", () => {
    expect(
      isRecommendableSpot(
        base({
          id: "tarifa",
          country: "Spain",
          nearestAirport: "XRY",
          destinationId: "xry",
        }),
      ),
    ).toBe(true);
  });

  it("still rejects YUL drive-from spots even when country is not paused", () => {
    const id = [...YUL_DRIVE_FROM_SPOT_IDS][0];
    expect(
      isRecommendableSpot(base({ id, country: "Canada" })),
    ).toBe(false);
  });
});
