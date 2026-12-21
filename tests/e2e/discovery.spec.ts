import { expect, test } from "@playwright/test";

function ymdIn(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

test("the public homepage exposes trip discovery", async ({ page }) => {
  await page.goto("/", { waitUntil: "domcontentloaded" });
  await expect(page).not.toHaveURL(/\/login/);
  // Hero H1 is in the shell (SSR fallback + hydrated HomeHero) — do not wait
  // on Open-Meteo/trending stream. Longer timeout absorbs slow CI webServer.
  await expect(page.getByRole("main")).toBeVisible({ timeout: 15_000 });
  await expect(
    page.getByRole("heading", { name: /best wind for your money/i }),
  ).toBeVisible({ timeout: 15_000 });
  await expect(page.getByRole("button", { name: /find deals/i })).toBeVisible({
    timeout: 15_000,
  });
});

test("deal sorting controls use literal labels", async ({ page }) => {
  await page.goto(`/deals?date_mode=fixed&depart=${ymdIn(30)}&return=${ymdIn(37)}`);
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

test("the initial deals page fills immediately with estimated fares", async ({ page }) => {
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
  await batchStarted;

  // New contract (Hendrik, 2026-07-20): the page fills to a full page
  // IMMEDIATELY. Even with the live fare batch deliberately stalled, every
  // card renders its distance-model estimate price instead of a skeleton or a
  // hold-back — no card sits hidden behind the loader waiting on a fare.
  await expect(page.getByText("#05", { exact: true })).toBeVisible();
  await expect(page.getByLabel("Loading fare")).toHaveCount(0);

  // Real fares swap in once the batch resolves; the full page stays full and
  // no fare skeletons are left behind.
  releaseBatch();
  await expect(page.getByLabel("Loading fare")).toHaveCount(0);
  await expect(page.getByText("#05", { exact: true })).toBeVisible();
});

test("Travelpayouts Drive loads once per public document", async ({ page }) => {
  const drive = "https://emrldco.com/NTMxNDY1.js?t=531465";
  let requests = 0;
  await page.route("https://emrldco.com/**", async (route) => {
    if (route.request().url() === drive) requests++;
    await route.fulfill({ contentType: "application/javascript", body: "" });
  });
  for (const path of ["/", "/blog"]) {
    requests = 0;
    await page.goto(path, { waitUntil: "load" });
    await expect(page.locator(`head script[src="${drive}"]`)).toHaveCount(1);
    expect(requests).toBe(1);
  }
});
