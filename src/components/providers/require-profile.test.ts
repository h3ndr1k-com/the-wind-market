import { describe, expect, it } from "vitest";
import { shouldShowProfileBanner } from "./require-profile";

const base = {
  mounted: true,
  exempt: false,
  completedAt: null,
  signedIn: false,
  name: "",
};

describe("shouldShowProfileBanner", () => {
  it("never nags when onboarding is complete", () => {
    expect(
      shouldShowProfileBanner({ ...base, completedAt: "2026-01-01T00:00:00.000Z" }),
    ).toBe(false);
  });

  it("never nags a signed-in user with completedAt but no display name", () => {
    expect(
      shouldShowProfileBanner({
        ...base,
        signedIn: true,
        completedAt: "2026-01-01T00:00:00.000Z",
      }),
    ).toBe(false);
  });

  it("never nags a signed-in user who filled in /profile before completedAt existed", () => {
    expect(
      shouldShowProfileBanner({ ...base, signedIn: true, name: "Hendrik" }),
    ).toBe(false);
  });

  it("nags a signed-in user with no completion and no name", () => {
    expect(shouldShowProfileBanner({ ...base, signedIn: true, name: "  " })).toBe(true);
  });

  it("nags an anonymous visitor before completion is recorded", () => {
    expect(shouldShowProfileBanner(base)).toBe(true);
    expect(shouldShowProfileBanner({ ...base, name: "Local only" })).toBe(true);
  });

  it("stays hidden on exempt routes", () => {
    expect(shouldShowProfileBanner({ ...base, exempt: true })).toBe(false);
  });

  it("waits until profile resolution finishes", () => {
    expect(shouldShowProfileBanner({ ...base, mounted: false })).toBe(false);
  });
});
