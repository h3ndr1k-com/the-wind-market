import { describe, expect, it } from "vitest";
import { profilePromptMode, shouldShowProfileBanner } from "./require-profile";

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

  it("never asks a signed-in user, even with no completion and no name", () => {
    expect(shouldShowProfileBanner({ ...base, signedIn: true, name: "  " })).toBe(false);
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

describe("profilePromptMode", () => {
  const fresh = { show: true, welcomeVisits: 0, welcomedThisSession: false };

  it("welcomes a new visitor with the bar on the first two visits", () => {
    expect(profilePromptMode(fresh)).toBe("bar");
    expect(profilePromptMode({ ...fresh, welcomeVisits: 1 })).toBe("bar");
  });

  it("keeps the bar for the rest of a session that was welcomed", () => {
    expect(profilePromptMode({ ...fresh, welcomeVisits: 2, welcomedThisSession: true })).toBe("bar");
  });

  it("shrinks to the nav button from the third visit", () => {
    expect(profilePromptMode({ ...fresh, welcomeVisits: 2 })).toBe("button");
    expect(profilePromptMode({ ...fresh, welcomeVisits: 9 })).toBe("button");
  });

  it("shows nothing when the profile prompt is not needed", () => {
    expect(profilePromptMode({ ...fresh, show: false })).toBeNull();
  });
});
