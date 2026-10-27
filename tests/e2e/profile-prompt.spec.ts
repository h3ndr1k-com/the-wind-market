import { expect, test } from "@playwright/test";

const completedProfile = {
  name: "Hendrik",
  homeAirport: "YUL",
  email: "test@example.com",
  completedAt: "2026-01-01T00:00:00.000Z",
  preferences: { currency: "CAD" },
  gear: [],
  notifications: { channels: ["email"], watchSpotIds: [], watchAirport: "", windThresholdKts: 18, windThresholdPct: 60, maxFlightPriceUsd: null, alertWind: false, alertFlight: false, alertWindValue: false, minWindValueStars: 4 },
};

test("completed profile never shows the complete-profile banner after auth resolves", async ({
  page,
}) => {
  await page.addInitScript((profile) => {
    localStorage.setItem("kite_user_profile", JSON.stringify(profile));
  }, completedProfile);

  await page.route("**/api/auth/me", async (route) => {
    await route.fulfill({
      json: {
        user: { id: "e2e-user", email: completedProfile.email },
        access_token: "test-access",
        refresh_token: "test-refresh",
      },
    });
  });

  await page.route("**/api/profile/load", async (route) => {
    await route.fulfill({
      json: {
        profile: {
          user_id: "e2e-user",
          email: completedProfile.email,
          display_name: completedProfile.name,
          home_airport: completedProfile.homeAirport,
          completed_at: completedProfile.completedAt,
          preferences: completedProfile.preferences,
        },
      },
    });
  });

  await page.goto("/deals?from=YUL", { waitUntil: "domcontentloaded" });

  await expect(page.getByText(/complete your profile/i)).toHaveCount(0, {
    timeout: 15_000,
  });
  await expect(page.locator("html")).not.toHaveAttribute(
    "data-profile-banner",
    "true",
    { timeout: 15_000 },
  );
});

test("incomplete profile still shows the banner once mounted", async ({
  page,
}) => {
  await page.route("**/api/auth/me", async (route) => {
    await route.fulfill({ json: { user: null, access_token: null, refresh_token: null } });
  });

  await page.goto("/deals?from=YUL", { waitUntil: "domcontentloaded" });

  await expect(page.getByRole("status")).toContainText(/complete your profile/i, {
    timeout: 15_000,
  });
});
