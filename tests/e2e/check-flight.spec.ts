import { expect, test, type Page } from "@playwright/test";

// Check flight shows the same fare as the card when the card's quote is fresh,
// says so when a re-quote moved the fare, and shows the whole return leg.

function ymd(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function trip() {
  const depart = new Date();
  depart.setDate(depart.getDate() + 20);
  const ret = new Date();
  ret.setDate(ret.getDate() + 27);
  return { depart: ymd(depart), ret: ymd(ret) };
}

function liveFare(amount: number, depart: string, ret: string) {
  return {
    amount: String(amount),
    amountUsd: amount,
    currency: "USD",
    deepLinkUrl: "https://www.skyscanner.com/",
    flightOfferId: "fixture",
    lastTicketingDate: null,
    outboundStops: 1,
    returnStops: 1,
    outboundDurationMin: 410,
    returnDurationMin: 395,
    outboundDepartTime: `${depart}T06:00:00`,
    outboundArrivalTime: `${depart}T12:50:00`,
    returnDepartTime: `${ret}T14:10:00`,
    returnArrivalTime: `${ret}T20:45:00`,
    carrier: "Air Canada",
    carrierIata: "AC",
    median90d: null,
    sampleCount: 0,
    cachedAt: new Date().toISOString(),
  };
}

async function stubPrice(page: Page, body: unknown) {
  const calls: string[] = [];
  await page.route("**/api/**", async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname === "/api/flights/price") {
      calls.push(url.search);
      return route.fulfill({ json: body });
    }
    return route.fulfill({ json: { user: null } });
  });
  return calls;
}

function flightsUrl(depart: string, ret: string, extra: Record<string, string> = {}) {
  const params = new URLSearchParams({
    origin: "YUL",
    destination: "PUJ",
    depart,
    return: ret,
    currency: "USD",
    ...extra,
  });
  return `/flights?${params.toString()}`;
}

test("a spot opened without dates links to a flexible search without requesting a fare", async ({ page }) => {
  const calls = await stubPrice(page, { amount: null });
  await page.clock.install();
  await page.goto("/spots/magong-longmen-beach?origin=YUL");
  const link = page.getByRole("link", { name: /check flights on skyscanner/i });
  await expect(link).toHaveAttribute("href", /\/transport\/flights\/yul\/tsa\/\?/);
  await page.clock.runFor(1000);
  expect(calls).toHaveLength(0);
});

test("a spot opened with dates requests the selected trip and keeps the dates in the booking link", async ({ page }) => {
  const calls = await stubPrice(page, { amount: null });
  const { depart, ret } = trip();
  await page.goto(`/spots/magong-longmen-beach?origin=YUL&depart=${depart}&return=${ret}`);
  await expect.poll(() => calls.length).toBeGreaterThan(0);
  const params = new URLSearchParams(calls[0]);
  expect(params.get("depart")).toBe(depart);
  expect(params.get("return")).toBe(ret);
  const link = page.getByRole("link", { name: /book skyscanner/i });
  const href = await link.getAttribute("href");
  const skyscannerDate = (date: string) => date.slice(2).replaceAll("-", "");
  expect(new URL(href!).pathname).toContain(`/yul/tsa/${skyscannerDate(depart)}/${skyscannerDate(ret)}/`);
});

test("return leg shows its times and duration", async ({ page }) => {
  const { depart, ret } = trip();
  await stubPrice(page, liveFare(724, depart, ret));
  await page.goto(flightsUrl(depart, ret), { waitUntil: "domcontentloaded" });
  await expect(page.getByText("USD 724")).toBeVisible({ timeout: 30_000 });
  const returnLeg = page.locator("div", { has: page.getByText(/^Return · /) }).last();
  await expect(returnLeg.getByText("6h 35m")).toBeVisible();
  await expect(returnLeg.getByText("—")).toHaveCount(0);
});

test("a fresh card quote is shown as-is, without a re-quote", async ({ page }) => {
  const { depart, ret } = trip();
  const calls = await stubPrice(page, liveFare(999, depart, ret));
  await page.goto(
    flightsUrl(depart, ret, {
      quoted_amount: "312",
      quoted_currency: "USD",
      quoted_checked_at: new Date(Date.now() - 5 * 60_000).toISOString(),
      quoted_ret_dep: `${ret}T14:10:00`,
      quoted_ret_arr: `${ret}T20:45:00`,
      quoted_ret_dur: "395",
    }),
    { waitUntil: "domcontentloaded" },
  );
  await expect(page.getByText("USD 312")).toBeVisible({ timeout: 30_000 });
  await expect(page.locator("[data-fare-changed]")).toHaveCount(0);
  await page.waitForTimeout(1500);
  expect(calls).toHaveLength(0);
});

test("an older card quote is re-quoted and a moved fare is called out", async ({ page }) => {
  const { depart, ret } = trip();
  await stubPrice(page, liveFare(350, depart, ret));
  await page.goto(
    flightsUrl(depart, ret, {
      quoted_amount: "312",
      quoted_currency: "USD",
      quoted_checked_at: new Date(Date.now() - 3 * 3600_000).toISOString(),
    }),
    { waitUntil: "domcontentloaded" },
  );
  await expect(page.getByText("USD 350")).toBeVisible({ timeout: 30_000 });
  await expect(page.locator("[data-fare-changed]")).toContainText("$312");
});
