import { describe, it, expect } from "vitest";
import type { KiteSpot } from "@/types";
import {
  isFlyToKiteDestination,
  YUL_DRIVE_FROM_SPOT_IDS,
} from "./fly-to-spots";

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

describe("isFlyToKiteDestination", () => {
  it("excludes known YUL drive-from lake spots", () => {
    for (const id of YUL_DRIVE_FROM_SPOT_IDS) {
      expect(isFlyToKiteDestination(base({ id }))).toBe(false);
    }
  });

  it("excludes short drive transfers from YUL", () => {
    expect(
      isFlyToKiteDestination(
        base({
          id: "some-local",
          transfer: {
            fromAirport: "YUL",
            mode: "drive",
            approxDurationHours: 1,
          },
        }),
      ),
    ).toBe(false);
  });

  it("includes world fly-to destinations", () => {
    expect(
      isFlyToKiteDestination(
        base({ id: "tarifa", nearestAirport: "XRY", destinationId: "xry" }),
      ),
    ).toBe(true);
  });
});
