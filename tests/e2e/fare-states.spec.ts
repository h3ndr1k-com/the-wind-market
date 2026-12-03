import { expect, test, type Page } from "@playwright/test";

// /deals cards never show an estimated fare: a spinner while the live lookup
// runs, the real fare when it lands, "No live fare" when there is none.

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

async function stub(page: Page, livePrice: (release: Promise<void>) => Promise<unknown>) {
  let release!: () => void;
  const released = new Promise<void>((r) => {
    release = r;
  });
  await page.route("**/api/**", async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname === "/api/wind") return route.fulfill({ json: windFixture(url) });
    if (url.pathname === "/api/flights/prices/batch") {
      // Cache read misses everywhere: only the live lookup can price a card.
      return route.fulfill({ json: { prices: {} } });
    }
    if (url.pathname === "/api/flights/price") {
      return route.fulfill({ json: await livePrice(released) });
    }
    return route.fulfill({ json: { user: null, reviews: [], riders: [] } });
  });
  return release;
}

test("cards show a spinner, then the live fare, never an estimate", async ({ page }) => {
  test.setTimeout(90_000);
  const release = await stub(page, async (released) => {
    await released;
    return {
      amount: "312", amountUsd: 312, currency: "USD", median90d: null, sampleCount: 0,
      discountPct: 0, isRoundTrip: true, priceCheckedAt: new Date().toISOString(),
      deepLinkUrl: "https://www.skyscanner.com/", flightOfferId: "fixture",
      lastTicketingDate: null, fareBasis: "cheapest-any-stops-v1",
    };
  });
  const { depart, ret } = trip();
  await page.goto(`/deals?from=YUL&date_mode=fixed&depart=${depart}&return=${ret}`, {
    waitUntil: "domcontentloaded",
  });
  const first = page.locator("[data-deal-rank='1']");
  await expect(first.locator("[data-fare-searching]")).toBeVisible({ timeout: 60_000 });
  await expect(page.getByText(/^est\.$/i)).toHaveCount(0);
  release();
  await expect(first.getByText("$312").filter({ visible: true })).toBeVisible({ timeout: 30_000 });
  await expect(first.locator("[data-fare-searching]")).toHaveCount(0);
  await expect(page.getByText(/^est\.$/i)).toHaveCount(0);
});

test("a card with no live fare says so instead of showing an estimate", async ({ page }) => {
  test.setTimeout(90_000);
  await stub(page, async () => ({ amount: null, reason: "no_results" }));
  const { depart, ret } = trip();
  await page.goto(`/deals?from=YUL&date_mode=fixed&depart=${depart}&return=${ret}`, {
    waitUntil: "domcontentloaded",
  });
  const first = page.locator("[data-deal-rank='1']");
  await expect(first.locator("[data-fare-none]")).toBeVisible({ timeout: 60_000 });
  await expect(first.getByText(/check flight for other dates/i)).toBeVisible();
  await expect(page.getByText(/^est\.$/i)).toHaveCount(0);
});

// A quote hidden as an outlier is not "no flights": the card says why and
// shows the route's typical fare so the rider knows what to look for.
test("a hidden outlier fare shows the typical route price", async ({ page }) => {
  test.setTimeout(90_000);
  await stub(page, async () => ({
    amount: null,
    currency: "USD",
    reason: "unreliable_quote",
    estimateUsd: 912,
  }));
  const { depart, ret } = trip();
  await page.goto(`/deals?from=YUL&date_mode=fixed&depart=${depart}&return=${ret}&currency=USD`, {
    waitUntil: "domcontentloaded",
  });
  const first = page.locator("[data-deal-rank='1']");
  await expect(first.locator("[data-fare-none]")).toContainText("Fare hidden: looks unreliable", {
    timeout: 60_000,
  });
  await expect(first.locator("[data-fare-hidden-estimate]")).toContainText("912");
  await expect(first.getByText(/no flights found/i)).toHaveCount(0);
});
