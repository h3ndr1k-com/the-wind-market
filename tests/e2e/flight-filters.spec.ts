import { expect, test, type Page } from "@playwright/test";

// Flight filters (Max stops + Max flight duration / price) on /deals.
//
// Regression: with a stops cap set, the cache-only batch answers every route
// with null (the cron only warms the uncapped tier). The duration / price
// filter read that null as "no fare" and removed EVERY card, so the page said
// "No destinations match your 2 active filters" before any live fare landed.

function ymd(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function trip() {
  const depart = new Date();
  depart.setDate(depart.getDate() + 3);
  const ret = new Date();
  ret.setDate(ret.getDate() + 8);
  return { depart: ymd(depart), ret: ymd(ret) };
}

function windFixture(url: URL) {
  const hourly = Array.from({ length: 14 * 24 }, (_, i) => {
    const date = new Date();
    date.setDate(date.getDate() + Math.floor(i / 24));
    const hour = i % 24;
    const isDay = hour >= 6 && hour < 18;
    const riding = isDay && hour >= 9 && hour < 15;
    return {
      time: `${date.toISOString().slice(0, 10)}T${String(hour).padStart(2, "0")}:00`,
      isDay,
      windSpeedKts: riding ? 18 : 6,
      gustSpeedKts: riding ? 20 : 8,
      windDirectionDeg: 90,
    };
  });
  return {
    forecasts: Object.fromEntries(
      (url.searchParams.get("spotIds") ?? "").split(",").map((id) => [id, hourly]),
    ),
  };
}

function fare(durationMin: number) {
  return {
    amount: "312", amountUsd: 312, currency: "USD", median90d: null, sampleCount: 0,
    discountPct: 0, isRoundTrip: true, priceCheckedAt: new Date().toISOString(),
    deepLinkUrl: "https://www.skyscanner.com/", flightOfferId: "fixture",
    lastTicketingDate: null, fareBasis: "cheapest-any-stops-v1",
    outboundStops: 1, returnStops: 1,
    outboundDurationMin: durationMin, returnDurationMin: durationMin,
  };
}

async function stub(page: Page, durationMin: number) {
  let release!: () => void;
  const released = new Promise<void>((r) => {
    release = r;
  });
  const priceQueries: string[] = [];
  let batchServedFn!: () => void;
  const batchServed = new Promise<void>((r) => {
    batchServedFn = r;
  });
  await page.route("**/api/**", async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname === "/api/wind") return route.fulfill({ json: windFixture(url) });
    if (url.pathname === "/api/flights/prices/batch") {
      // Cache read misses everywhere, as it does for any stops-capped search.
      await route.fulfill({ json: { prices: {} } });
      batchServedFn();
      return;
    }
    if (url.pathname === "/api/flights/price") {
      priceQueries.push(url.search);
      await released;
      return route.fulfill({ json: fare(durationMin) });
    }
    return route.fulfill({ json: { user: null, reviews: [], riders: [] } });
  });
  // Resolves once the all-miss batch answer is in and the page had time to act on it.
  const batchSettled = async () => {
    await batchServed;
    await page.waitForTimeout(1500);
  };
  return { release, priceQueries, batchSettled };
}

test("stops cap + duration cap keeps cards while fares load, then shows them", async ({ page }) => {
  test.setTimeout(120_000);
  const { release, priceQueries, batchSettled } = await stub(page, 9 * 60);
  const { depart, ret } = trip();
  await page.goto(
    `/deals?from=YUL&date_mode=fixed&depart=${depart}&return=${ret}&max_stops=1&max_dur=15`,
    { waitUntil: "domcontentloaded" },
  );
  const first = page.locator("[data-deal-rank='1']");
  // Before any live fare lands the card must already be listed, with a spinner,
  // also after the cache-only batch answered "miss" for every route.
  await batchSettled();
  await expect(first.locator("[data-fare-searching]")).toBeVisible({ timeout: 60_000 });
  await expect(page.getByText(/No destinations match/i)).toHaveCount(0);
  release();
  await expect(first.getByText("$312").filter({ visible: true })).toBeVisible({ timeout: 30_000 });
  // The stops cap reached the live lookup.
  expect(priceQueries.length).toBeGreaterThan(0);
  expect(priceQueries.every((q) => q.includes("max_stops=1"))).toBe(true);
});

test("non-stop + duration cap keeps cards while fares load", async ({ page }) => {
  test.setTimeout(120_000);
  const { release, batchSettled } = await stub(page, 9 * 60);
  const { depart, ret } = trip();
  await page.goto(
    `/deals?from=YUL&date_mode=fixed&depart=${depart}&return=${ret}&max_stops=0&max_dur=15`,
    { waitUntil: "domcontentloaded" },
  );
  const first = page.locator("[data-deal-rank='1']");
  await batchSettled();
  await expect(first.locator("[data-fare-searching]")).toBeVisible({ timeout: 60_000 });
  release();
  await expect(first.getByText("$312").filter({ visible: true })).toBeVisible({ timeout: 30_000 });
});

test("a fare longer than the duration cap is removed once it lands", async ({ page }) => {
  test.setTimeout(120_000);
  const { release } = await stub(page, 20 * 60);
  const { depart, ret } = trip();
  await page.goto(
    `/deals?from=YUL&date_mode=fixed&depart=${depart}&return=${ret}&max_stops=1&max_dur=15`,
    { waitUntil: "domcontentloaded" },
  );
  await expect(page.locator("[data-deal-rank='1']")).toBeVisible({ timeout: 60_000 });
  release();
  await expect(page.locator("[data-deal-rank]")).toHaveCount(0, { timeout: 60_000 });
  await expect(page.getByText(/0 destinations shown/i)).toBeVisible();
});
