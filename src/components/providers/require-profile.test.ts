import { describe, expect, it } from "vitest";
import { shouldShowProfileBanner } from "./require-profile";

describe("shouldShowProfileBanner", () => {
  it("never nags when onboarding is complete", () => {
    expect(
      shouldShowProfileBanner({
        mounted: true,
        exempt: false,
        completedAt: "2026-01-01T00:00:00.000Z",
      }),
    ).toBe(false);
  });

  it("nags only before completion is recorded", () => {
    expect(
      shouldShowProfileBanner({
        mounted: true,
        exempt: false,
        completedAt: null,
      }),
    ).toBe(true);
  });

  it("stays hidden on exempt routes", () => {
    expect(
      shouldShowProfileBanner({
        mounted: true,
        exempt: true,
        completedAt: null,
      }),
    ).toBe(false);
  });

  it("waits until profile resolution finishes", () => {
    expect(
      shouldShowProfileBanner({
        mounted: false,
        exempt: false,
        completedAt: null,
      }),
    ).toBe(false);
  });
});
