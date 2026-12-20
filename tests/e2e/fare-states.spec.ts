import { expect, test, type Page } from "@playwright/test";

// /deals cards never show an estimated fare: a spinner while the live lookup
// runs, the real fare when it lands; a destination with no fare is left off.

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

for (const [spot, destinationId, airport, origin] of [
  ["paros-new-golden-beach", "pas_direct", "PAS", "ATH"],
  ["naxos-mikri-vigla", "jnx_direct", "JNX", "ATH"],
  ["naxos-agios-georgios", "jnx_direct", "JNX", "ATH"],
  ["fremantle-port-beach", "per", "PER", "SYD"],
  ["airlie-beach-au", "ppp", "PPP", "SYD"],
  ["utila-honduras", "rtb_utila", "RTB", "MIA"],
]) {
  test(`Deals finds ${spot} and carries the trip into Check flight`, async ({ page }) => {
    await stub(page, async () => ({
      amount: "312", amountUsd: 312, currency: "USD", median90d: null, sampleCount: 0,
      discountPct: 0, isRoundTrip: true, priceCheckedAt: new Date().toISOString(),
      deepLinkUrl: "https://www.skyscanner.com/", flightOfferId: "fixture",
      lastTicketingDate: null, fareBasis: "cheapest-any-stops-v1",
    }));
    const { depart, ret } = trip();
    const query = new URLSearchParams({
      from: origin, date_mode: "fixed", depart, return: ret,
      dest_type: "spot", dest: spot, currency: "USD",
    });
    await page.goto(`/deals?${query}`, { waitUntil: "domcontentloaded" });
    const card = page.locator(`[data-deal-id="${destinationId}"]`);
    const link = card.getByRole("link", { name: /check flight/i });
    await expect(link).toHaveAttribute("href", /quoted_amount=312/, { timeout: 30_000 });
    const booking = new URL((await link.getAttribute("href"))!, page.url());
    expect(Object.fromEntries(booking.searchParams)).toMatchObject({
      origin, destination: airport, depart, return: ret, spot,
    });
    await link.click();
    const skyscannerDate = (date: string) => date.slice(2).replaceAll("-", "");
    await expect(page.getByRole("link", { name: "Search flights" })).toHaveAttribute(
      "href",
      new RegExp(`/transport/flights/${origin.toLowerCase()}/${airport.toLowerCase()}/${skyscannerDate(depart)}/${skyscannerDate(ret)}/`),
    );
  });
}

test("Utila uses a preloaded fare and keeps the itinerary through to booking", async ({ page }) => {
  const departure = new Date();
  departure.setDate(departure.getDate() + 35);
  const returning = new Date(departure);
  returning.setDate(returning.getDate() + 7);
  const depart = ymd(departure);
  const ret = ymd(returning);
  const routeKey = ["MIA", "RTB", depart, ret, 1, ""].join(":");
  const preloaded = {
    amount: "312", amountUsd: 312, currency: "USD", isRoundTrip: true,
    priceCheckedAt: new Date().toISOString(), fareBasis: "cheapest-any-stops-v1",
    deepLinkUrl: "https://www.skyscanner.com/", flightOfferId: "preloaded-fixture",
    lastTicketingDate: null,
  };
  // The quiet live re-check gets the same fresh fare back, as the server does
  // when the preloaded row is younger than max_age_min.
  await stub(page, async () => ({ ...preloaded, median90d: null, sampleCount: 0, discountPct: 0 }));
  let batchAsked = false;
  await page.route("**/api/flights/prices/batch", (route) => {
    expect(route.request().postDataJSON().routes).toContainEqual(expect.objectContaining({
      origin: "MIA", destination: "RTB", depart, returnDate: ret, adults: 1,
    }));
    batchAsked = true;
    return route.fulfill({ json: { source: "l2", prices: { [routeKey]: preloaded } } });
  });

  await page.goto(`/deals?from=MIA&date_mode=fixed&depart=${depart}&return=${ret}&dest_type=spot&dest=utila-honduras&currency=USD`);
  const card = page.locator('[data-deal-id="rtb_utila"]');
  await expect(card.getByText("$312").filter({ visible: true })).toBeVisible();
  const link = card.getByRole("link", { name: /check flight/i });
  await expect(link).toHaveAttribute("href", /quoted_amount=312/);
  await link.click();
  const skyscannerDate = (date: string) => date.slice(2).replaceAll("-", "");
  await expect(page.getByRole("link", { name: "Search flights" })).toHaveAttribute(
    "href",
    new RegExp(`/transport/flights/mia/rtb/${skyscannerDate(depart)}/${skyscannerDate(ret)}/`),
  );
  expect(batchAsked).toBe(true);

  await page.goto("/spots/utila-honduras");
  await expect(page.getByText(/fly to.*RTB.*1h ferry.*Utila/i)).toBeVisible();
});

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

// A destination whose live search found no bookable fare is left off the
// list, and the next-ranked destination takes its place.
test("destinations with no live fare are left off the list", async ({ page }) => {
  test.setTimeout(120_000);
  await stub(page, async () => ({ amount: null, reason: "no_results" }));
  const { depart, ret } = trip();
  await page.goto(`/deals?from=YUL&date_mode=fixed&depart=${depart}&return=${ret}`, {
    waitUntil: "domcontentloaded",
  });
  await expect(page.getByText("No confirmed fares found for these dates.")).toBeVisible({
    timeout: 90_000,
  });
  await expect(page.locator("[data-deal-id]")).toHaveCount(0, { timeout: 90_000 });
  await expect(page.getByText(/no flights found/i)).toHaveCount(0);
});

test("hidden no-fare destinations are backfilled from the next-ranked ones", async ({ page }) => {
  test.setTimeout(120_000);
  // Deterministic split: airports whose code starts with A–F have no fare
  // (hides a few first-page cards, well under the 10-card backfill cap).
  const noFareAirports = new Set<string>();
  const appends: string[] = [];
  page.on("console", (m) => {
    if (/\[deals\].* append \d+/.test(m.text())) appends.push(m.text());
  });
  await stub(page, async () => null);
  await page.unroute("**/api/**");
  await page.route("**/api/**", async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname === "/api/wind") return route.fulfill({ json: windFixture(url) });
    if (url.pathname === "/api/flights/prices/batch") return route.fulfill({ json: { prices: {} } });
    if (url.pathname === "/api/flights/price") {
      const dest = (url.searchParams.get("destination") ?? "").toUpperCase();
      if (dest < "G") {
        noFareAirports.add(dest);
        return route.fulfill({ json: { amount: null, reason: "no_results" } });
      }
      return route.fulfill({
        json: {
          amount: "312", amountUsd: 312, currency: "USD", median90d: null, sampleCount: 0,
          discountPct: 0, isRoundTrip: true, priceCheckedAt: new Date().toISOString(),
          deepLinkUrl: "https://www.skyscanner.com/", flightOfferId: "fixture",
          lastTicketingDate: null, fareBasis: "cheapest-any-stops-v1",
        },
      });
    }
    return route.fulfill({ json: { user: null, reviews: [], riders: [] } });
  });
  const { depart, ret } = trip();
  await page.goto(`/deals?from=YUL&date_mode=fixed&depart=${depart}&return=${ret}&currency=USD`, {
    waitUntil: "domcontentloaded",
  });
  const cards = page.locator("[data-deal-id]");
  await expect(cards.first()).toBeVisible({ timeout: 60_000 });
  // Backfill runs in rounds after each settled pass. Once the list settles:
  // a full page, every card priced, none saying "No flights found".
  await expect(async () => {
    await expect(page.locator("[data-fare-searching]")).toHaveCount(0);
    await expect(cards).toHaveCount(10);
    await expect(page.getByText(/no flights found/i)).toHaveCount(0);
    const priced = await cards.evaluateAll(
      (els) => els.filter((el) => /\$312/.test(el.textContent ?? "")).length,
    );
    expect(priced).toBe(10);
  }).toPass({ timeout: 90_000, intervals: [1_000] });
  expect(noFareAirports.size).toBeGreaterThan(0);
  // At least one backfill round pulled in replacement destinations.
  expect(appends.length).toBeGreaterThan(0);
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
