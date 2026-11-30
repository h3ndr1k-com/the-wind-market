import { describe, it, expect } from "vitest";
import type { KiteSpot } from "@/types";
import {
  isCountryPaused,
  isRecommendableSpot,
  isSpotPaused,
  MANUAL_PAUSED_COUNTRIES,
  MANUAL_PAUSED_SPOT_IDS,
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
  it("lists Cuba and other paused countries", () => {
    expect(MANUAL_PAUSED_COUNTRIES.has("Cuba")).toBe(true);
    expect(isCountryPaused("Cuba")).toBe(true);
    expect(isCountryPaused("Venezuela")).toBe(true);
    expect(isCountryPaused("Israel")).toBe(true);
    expect(isCountryPaused("Oman")).toBe(true);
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

  it("rejects other paused-country fly-to spots", () => {
    expect(
      isRecommendableSpot(
        base({
          id: "el-yaque",
          country: "Venezuela",
          nearestAirport: "PMV",
          destinationId: "pmv",
        }),
      ),
    ).toBe(false);
    expect(
      isRecommendableSpot(
        base({
          id: "haifa",
          country: "Israel",
          nearestAirport: "HFA",
          destinationId: "hfa",
        }),
      ),
    ).toBe(false);
    expect(MANUAL_PAUSED_COUNTRIES.has("Mauritania")).toBe(true);
    expect(
      isRecommendableSpot(
        base({
          id: "nouadhibou-mauritania",
          country: "Mauritania",
          nearestAirport: "NDB",
          destinationId: "ndb",
        }),
      ),
    ).toBe(false);
  });

  it("pauses Dakhla by spot id even though country is Morocco", () => {
    expect(MANUAL_PAUSED_SPOT_IDS.has("dakhla-morocco")).toBe(true);
    expect(MANUAL_PAUSED_SPOT_IDS.has("dakhla-lagoon-morocco")).toBe(true);
    expect(isSpotPaused("dakhla-lagoon-morocco")).toBe(true);
    expect(
      isRecommendableSpot(
        base({
          id: "dakhla-lagoon-morocco",
          country: "Morocco",
          nearestAirport: "VIL",
          destinationId: "vil",
        }),
      ),
    ).toBe(false);
    expect(
      isRecommendableSpot(
        base({
          id: "dakhla-morocco",
          country: "Morocco",
          nearestAirport: "CMN",
          destinationId: "vil",
        }),
      ),
    ).toBe(false);
    // Other Morocco fly-to spots stay recommendable.
    expect(
      isRecommendableSpot(
        base({
          id: "essaouira",
          country: "Morocco",
          nearestAirport: "ESU",
          destinationId: "esu",
        }),
      ),
    ).toBe(true);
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
