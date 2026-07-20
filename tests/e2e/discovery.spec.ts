import { expect, test } from "@playwright/test";

test("the public homepage exposes trip discovery", async ({ page }) => {
  await page.goto("/");
  await expect(page).not.toHaveURL(/\/login/);
  await expect(page.getByRole("heading", { name: /best wind for your money/i })).toBeVisible();
  await expect(page.getByRole("button", { name: /find deals/i })).toBeVisible();
});

test("deal sorting controls use literal labels", async ({ page }) => {
  await page.goto("/deals?date_mode=flex&trip_len=7");
  await expect(page.getByRole("heading", { name: /best wind deals/i })).toBeVisible();

  const bestValue = page.getByRole("button", { name: /best value/i });
  const mostWind = page.getByRole("button", { name: /most wind/i });
  const bestDeals = page.getByRole("button", { name: /best deals/i });
  await expect(bestValue).toBeVisible();
  await expect(mostWind).toBeVisible();
  await expect(bestDeals).toBeVisible();

  await bestDeals.click();
  await expect(bestDeals).toHaveClass(/bg-primary/);
});

test("keyboard users can skip repeated navigation", async ({ page }) => {
  await page.goto("/");
  await page.keyboard.press("Tab");
  const skip = page.getByRole("link", { name: /skip to main content/i });
  await expect(skip).toBeFocused();
  await skip.press("Enter");
  await expect(page.locator("#main-content")).toBeFocused();
});

test("the initial deals loader waits for five live-fare outcomes", async ({ page }) => {
  let markBatchStarted!: () => void;
  let releaseBatch!: () => void;
  const batchStarted = new Promise<void>((resolve) => {
    markBatchStarted = resolve;
  });
  const batchReleased = new Promise<void>((resolve) => {
    releaseBatch = resolve;
  });

  await page.route("**/api/flights/prices/batch", async (route) => {
    markBatchStarted();
    await batchReleased;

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
      body.routes.map((pricedRoute, index) => {
        const key = [
          pricedRoute.origin.toUpperCase(),
          pricedRoute.destination.toUpperCase(),
          pricedRoute.depart,
          pricedRoute.returnDate ?? "",
          pricedRoute.adults ?? 1,
          // Batch response keys intentionally omit display currency; the
          // server converts the value but keys the result from each route.
          "",
        ].join(":") + stopsSuffix;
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
          },
        ];
      }),
    );
    await route.fulfill({ json: { prices, source: "l2" } });
  });

  const departDate = new Date();
  // Beyond the live-forecast horizon so the worldwide climatology pool
  // reliably contains at least five destinations in every season.
  departDate.setUTCDate(departDate.getUTCDate() + 45);
  const returnDate = new Date(departDate);
  returnDate.setUTCDate(returnDate.getUTCDate() + 7);
  const depart = departDate.toISOString().slice(0, 10);
  const returning = returnDate.toISOString().slice(0, 10);
  await page.goto(
    `/deals?from=YUL&date_mode=fixed&depart=${depart}&return=${returning}`,
  );
  // Fixed-date searches now complete the worldwide wind comparison before
  // opening the fare batch, so wait for the intercepted request rather than
  // assuming the UI has already moved past its wind-progress phase.
  await batchStarted;
  const progress = page.getByRole("progressbar", { name: /checking live fares/i });
  await expect(progress).toBeVisible();

  // The fare request is deliberately unresolved: cards must remain behind
  // the loader instead of appearing with five independent price skeletons.
  await expect(progress).toBeVisible();
  await expect(progress).toHaveAccessibleName(/0 of 5/);
  await expect(page.getByText("#05", { exact: true })).toHaveCount(0);

  releaseBatch();
  await expect(progress).toBeHidden({ timeout: 15_000 });
  await expect(page.getByText("#05", { exact: true })).toBeVisible();
  await expect(page.getByLabel("Loading fare")).toHaveCount(0);
});
