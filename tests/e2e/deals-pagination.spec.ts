import { expect, test, type Page } from "@playwright/test";

/** Beyond the live-forecast horizon so climatology fills a full page. */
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

// Fare depends only on the destination, never on its position in a request
// or on which endpoint answered: Load more re-batches a larger cohort, and a
// position-based fare changed every shown card's price, re-sorted the list by
// value and moved the card under test.
function fareFor(destination: string): number {
  const code = destination.toUpperCase();
  return 450 + ([...code].reduce((sum, ch) => (sum * 31 + ch.charCodeAt(0)) % 9973, 7) % 40) * 10;
}

async function mockFareBatch(page: Page) {
  // The background live refresh re-quotes each card through this endpoint.
  // Unmocked it reaches the dev server, where every test shares one
  // rate-limit bucket, so which cards got a fare varied from run to run.
  await page.route("**/api/flights/price?**", async (route) => {
    const params = new URL(route.request().url()).searchParams;
    const fare = fareFor(params.get("destination") ?? "");
    await route.fulfill({
      json: {
        amount: String(fare),
        amountUsd: fare,
        currency: params.get("currency") ?? "USD",
        deepLinkUrl: "https://www.skyscanner.com/",
        flightOfferId: `test-${params.get("destination")}`,
        lastTicketingDate: null,
        outboundStops: 1,
        returnStops: 1,
        cachedAt: new Date().toISOString(),
        stale: false,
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
      maxStops?: number;
    };
    const stopsSuffix =
      body.maxStops === 0
        ? ":NS"
        : body.maxStops === 1 || body.maxStops === 2
          ? `:CAP${body.maxStops}`
          : "";
    const prices = Object.fromEntries(
      body.routes.map((pricedRoute) => {
        const fare = fareFor(pricedRoute.destination);
        const key =
          [
            pricedRoute.origin.toUpperCase(),
            pricedRoute.destination.toUpperCase(),
            pricedRoute.depart,
            pricedRoute.returnDate ?? "",
            pricedRoute.adults ?? 1,
            "",
          ].join(":") + stopsSuffix;
        return [
          key,
          {
            amount: String(fare),
            amountUsd: fare,
            currency: body.currency,
            isRoundTrip: true,
            deepLinkUrl: "https://www.skyscanner.com/",
            flightOfferId: `test-${pricedRoute.destination}`,
            lastTicketingDate: null,
            outboundStops: 1,
            returnStops: 1,
          },
        ];
      }),
    );
    await route.fulfill({ json: { prices, source: "l2" } });
  });
}

test("load more keeps card 10 in view; back from flights keeps 20 cards + scroll", async ({
  page,
}) => {
  // Two full deals loads, Load more and a Check flight round trip: ~10s on
  // an idle machine, past the 30s default on a loaded CI runner.
  test.setTimeout(180_000);
  await mockFareBatch(page);
  const { depart, returning } = farTripDates();

  await page.goto(
    `/deals?from=YUL&date_mode=fixed&depart=${depart}&return=${returning}`,
    { waitUntil: "domcontentloaded" },
  );

  const card10 = page.getByText("#10", { exact: true });
  await expect(card10).toBeVisible({ timeout: 90_000 });

  await expect
    .poll(
      async () => {
        await card10.scrollIntoViewIfNeeded();
        return card10.evaluate((el) => {
          const rect = el.getBoundingClientRect();
          return rect.bottom > 0 && rect.top < window.innerHeight;
        });
      },
      { timeout: 15_000 },
    )
    .toBe(true);
  const before = await card10.evaluate((el) => {
    const rect = el.getBoundingClientRect();
    return { top: rect.top, scrollY: window.scrollY };
  });

  const loadMore = page.getByRole("button", { name: /load more/i });
  await expect(loadMore).toBeVisible({ timeout: 30_000 });
  // Click without Playwright scrolling the button into view — on mobile that
  // alone moves #10 above the fold and falsely fails the stay-in-view check.
  await loadMore.evaluate((el: HTMLButtonElement) => el.click());

  await expect(page).toHaveURL(/[?&]n=20(?:&|$)/, { timeout: 15_000 });
  await expect(page.getByText("#20", { exact: true })).toBeVisible({
    timeout: 60_000,
  });

  // Card 10 must stay on screen — the old bug collapsed the list and jumped
  // scroll to the top so #10 left the viewport. Allow modest scroll drift from
  // appended-row layout; forbidding a jump-to-top is the contract.
  await expect
    .poll(async () =>
      card10.evaluate((el) => {
        const rect = el.getBoundingClientRect();
        return rect.bottom > 0 && rect.top < window.innerHeight;
      }),
    )
    .toBe(true);
  const afterScrollY = await page.evaluate(() => window.scrollY);
  expect(afterScrollY).toBeGreaterThan(Math.max(0, before.scrollY - 80));

  // Click Check flight on a mid-list card so scroll restore has an anchor.
  const midCard = page.locator('[data-deal-rank="10"]');
  await midCard.scrollIntoViewIfNeeded();
  const clickedId = await midCard.getAttribute("data-deal-id");
  expect(clickedId).toBeTruthy();
  const checkFlight = midCard.getByRole("link", { name: /check flight/i });
  await expect(checkFlight).toBeVisible({ timeout: 30_000 });
  await checkFlight.click();
  await expect(page).toHaveURL(/\/flights\?/, { timeout: 30_000 });

  await page.goBack({ waitUntil: "domcontentloaded" });
  await expect(page).toHaveURL(/\/deals\?/, { timeout: 30_000 });
  await expect(page).toHaveURL(/[?&]n=20(?:&|$)/);

  await expect(page.getByText("#20", { exact: true })).toBeVisible({
    timeout: 90_000,
  });
  await expect(page.getByText("#10", { exact: true })).toBeVisible();

  // The clicked card is back in the viewport and is #10 again once fares
  // have re-sorted the remounted list (scrollY alone is flaky while images
  // and fare chips finish laying out).
  await expect
    .poll(
      async () =>
        page.locator(`[data-deal-id="${clickedId}"]`).evaluate((el) => {
          const rect = el.getBoundingClientRect();
          return (
            el.getAttribute("data-deal-rank") === "10" &&
            rect.bottom > 0 &&
            rect.top < window.innerHeight
          );
        }),
      { timeout: 15_000 },
    )
    .toBe(true);
});

test("back from a spot page returns to the clicked card; a fresh visit opens at the top", async ({
  page,
}) => {
  test.setTimeout(240_000);
  await mockFareBatch(page);
  const { depart, returning } = farTripDates();
  const dealsUrl = `/deals?from=YUL&date_mode=fixed&depart=${depart}&return=${returning}`;

  await page.goto(dealsUrl, { waitUntil: "domcontentloaded" });

  const card8 = page.locator('[data-deal-rank="8"]');
  await expect(card8).toBeVisible({ timeout: 90_000 });
  await card8.scrollIntoViewIfNeeded();
  expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(400);

  // The wind-value zone links to the spot page (not /flights).
  const spotLink = card8.locator('a[href^="/spots/"]').first();
  await expect(spotLink).toBeVisible({ timeout: 30_000 });
  await spotLink.click();
  await expect(page).toHaveURL(/\/spots\//, { timeout: 60_000 });
  await expect(page.locator("main h1").first()).toBeVisible({ timeout: 60_000 });
  // Read down the spot page before going back.
  await page.evaluate(() => window.scrollTo(0, 1200));

  await page.goBack({ waitUntil: "domcontentloaded" });
  await expect(page).toHaveURL(/\/deals\?/, { timeout: 30_000 });
  await expect(card8).toBeVisible({ timeout: 90_000 });
  await expect
    .poll(
      async () =>
        card8.evaluate((el) => {
          const rect = el.getBoundingClientRect();
          return rect.bottom > 0 && rect.top < window.innerHeight;
        }),
      { timeout: 15_000 },
    )
    .toBe(true);

  // Leave through a card again, then open the same search as a NEW visit:
  // the saved position belongs to the old history entry and must not apply.
  await card8.locator('a[href^="/spots/"]').first().click();
  await expect(page).toHaveURL(/\/spots\//, { timeout: 60_000 });
  await page.goto(dealsUrl, { waitUntil: "domcontentloaded" });
  await expect(page.locator('[data-deal-rank="1"]')).toBeVisible({
    timeout: 90_000,
  });
  await page.waitForTimeout(1_000);
  expect(await page.evaluate(() => window.scrollY)).toBeLessThan(24);
});
