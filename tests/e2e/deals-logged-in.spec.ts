import { expect, test, type Page } from "@playwright/test";

const completedProfile = {
  name: "E2E Rider",
  homeAirport: "YUL",
  email: "e2e@example.com",
  completedAt: "2026-01-01T00:00:00.000Z",
  weightKg: 75,
  preferences: { currency: "CAD", windSpeedUnit: "knots" },
  gear: [],
  notifications: {
    channels: ["email"],
    watchSpotIds: [],
    watchAirport: "",
    windThresholdKts: 18,
    windThresholdPct: 60,
    maxFlightPriceUsd: null,
    alertWind: false,
    alertFlight: false,
    alertWindValue: false,
    minWindValueStars: 4,
  },
};

function farTripDates() {
  const departDate = new Date();
  departDate.setUTCDate(departDate.getUTCDate() + 45);
  const returnDate = new Date(departDate);
  returnDate.setUTCDate(returnDate.getUTCDate() + 7);
  return {
    depart: departDate.toISOString().slice(0, 10),
    returning: returnDate.toISOString().slice(0, 10),
  };
}

async function mockLoggedInDeals(page: Page) {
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
          weight_kg: completedProfile.weightKg,
          gear: [],
          favorite_spots: [],
        },
      },
    });
  });

  await page.route("**/api/flights/prices/batch", async (route) => {
    const body = route.request().postDataJSON() as {
      routes: Array<{
        origin: string;
        destination: string;
        depart: string;
        returnDate?: string;
        adults?: number;
      }>;
      currency: string;
    };
    const prices = Object.fromEntries(
      body.routes.map((r, index) => {
        const key = [
          r.origin.toUpperCase(),
          r.destination.toUpperCase(),
          r.depart,
          r.returnDate ?? "",
          r.adults ?? 1,
          "",
        ].join(":");
        return [
          key,
          {
            amount: String(450 + index * 10),
            amountUsd: 450 + index * 10,
            currency: body.currency,
            isRoundTrip: true,
            deepLinkUrl: "https://www.skyscanner.com/",
            flightOfferId: `test-${index}`,
            lastTicketingDate: null,
            outboundStops: 1,
            returnStops: 1,
          },
        ];
      }),
    );
    await route.fulfill({ json: { prices, source: "l2" } });
  });

  await page.route("**/api/flights/price**", async (route) => {
    const url = new URL(route.request().url());
    await route.fulfill({
      json: {
        amount: "460",
        amountUsd: 460,
        currency: url.searchParams.get("currency") ?? "CAD",
        isRoundTrip: true,
        deepLinkUrl: "https://www.skyscanner.com/",
        flightOfferId: "e2e-live",
        lastTicketingDate: null,
        outboundStops: 1,
        returnStops: 1,
      },
    });
  });
}

function collectUpdateLoopErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on("console", (msg) => {
    if (/Maximum update depth/i.test(msg.text())) errors.push(msg.text());
  });
  page.on("pageerror", (err) => {
    if (/Maximum update depth/i.test(String(err))) errors.push(String(err));
  });
  return errors;
}

test("logged-in deals: Check flight, Back, and Load more stay responsive", async ({
  page,
}) => {
  test.setTimeout(240_000);
  const loopErrors = collectUpdateLoopErrors(page);
  await mockLoggedInDeals(page);
  const { depart, returning } = farTripDates();

  await page.goto(
    `/deals?from=YUL&date_mode=fixed&depart=${depart}&return=${returning}`,
    { waitUntil: "domcontentloaded" },
  );

  await expect(page.getByText("#10", { exact: true })).toBeVisible({
    timeout: 90_000,
  });

  const loadMore = page.getByRole("button", { name: /load more/i });
  await expect(loadMore).toBeVisible({ timeout: 30_000 });
  await loadMore.evaluate((el: HTMLButtonElement) => el.click());
  await expect(page).toHaveURL(/[?&]n=20(?:&|$)/, { timeout: 15_000 });

  const checkFlight = page
    .locator('[data-deal-rank="3"]')
    .getByRole("link", { name: /check flight/i });
  await expect(checkFlight).toBeVisible({ timeout: 30_000 });
  await checkFlight.click();
  await expect(page).toHaveURL(/\/flights\?/, { timeout: 30_000 });

  await page.goBack({ waitUntil: "domcontentloaded" });
  await expect(page).toHaveURL(/\/deals\?/, { timeout: 30_000 });

  await expect(
    page.getByRole("button", { name: /back to search/i }),
  ).toBeVisible({ timeout: 15_000 });
  await page.getByRole("button", { name: /back to search/i }).click();
  await expect(page).toHaveURL(/\//, { timeout: 15_000 });
  await page.goto(
    `/deals?from=YUL&date_mode=fixed&depart=${depart}&return=${returning}&n=20`,
    { waitUntil: "domcontentloaded" },
  );

  await expect(page.getByText("#10", { exact: true })).toBeVisible({
    timeout: 90_000,
  });
  expect(loopErrors).toEqual([]);
});

// The freeze needs fewer matching destinations than the page size: the
// fixed-selection effect then re-set the same ids on every render. A narrow
// country reproduces it without Load more; the fare cap covers Load more.
for (const scope of [
  "dest_type=country&dest=Egypt",
  "max_price=500",
]) {
  test(`deals with fewer results than the page size stay responsive (${scope})`, async ({
    page,
  }) => {
    test.setTimeout(180_000);
    const loopErrors = collectUpdateLoopErrors(page);
    await mockLoggedInDeals(page);
    const { depart, returning } = farTripDates();

    await page.goto(
      `/deals?from=YUL&date_mode=fixed&depart=${depart}&return=${returning}&${scope}`,
      { waitUntil: "domcontentloaded" },
    );
    await expect(page.locator("[data-deal-rank]").first()).toBeVisible({
      timeout: 90_000,
    });

    const loadMore = page.getByRole("button", { name: /load more/i });
    if (await loadMore.isVisible()) {
      await loadMore.evaluate((el: HTMLButtonElement) => el.click());
      await expect(page).toHaveURL(/[?&]n=20(?:&|$)/, { timeout: 15_000 });
    }
    // Give a render loop time to trip React's update-depth guard.
    await page.waitForTimeout(5_000);

    expect(loopErrors).toEqual([]);
    await expect(
      page.getByRole("button", { name: /back to search/i }),
    ).toBeEnabled({ timeout: 5_000 });
  });
}
