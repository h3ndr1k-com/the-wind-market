import { expect, test, type Page } from "@playwright/test";

/** Beyond the live-forecast horizon; dates only need to be valid ISO. */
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

const FARE_SOURCE_FLASH = [
  /showing the fare from find deals/i,
  /fresher live quote/i,
  /checking for a fresher/i,
  /checking latest fare/i,
  /this usually takes a few seconds/i,
  /fare from deals/i,
];

function checkFlightUrl(depart: string, returning: string) {
  const params = new URLSearchParams({
    origin: "YUL",
    destination: "POP",
    depart,
    return: returning,
    currency: "CAD",
    spot: "cabarete",
    quoted_amount: "612",
    quoted_currency: "CAD",
    quoted_out_stops: "1",
    quoted_ret_stops: "1",
    quoted_out_dur: "240",
    quoted_ret_dur: "250",
    quoted_carrier: "Air Canada",
    quoted_link: "https://www.skyscanner.com/",
    quoted_median: "900",
    quoted_samples: "12",
    quoted_typical_source: "history",
    quoted_mock: "1",
    // Older than the 1 h handoff window, so Check flight re-quotes live.
    quoted_checked_at: new Date(Date.now() - 2 * 3600_000).toISOString(),
  });
  return `/flights?${params.toString()}`;
}

async function holdLiveQuote(page: Page, release: Promise<void>) {
  await page.route("**/api/flights/price**", async (route) => {
    await release;
    const url = new URL(route.request().url());
    await route.fulfill({
      json: {
        amount: "498",
        amountUsd: 360,
        currency: url.searchParams.get("currency") ?? "CAD",
        isRoundTrip: true,
        deepLinkUrl: "https://www.skyscanner.com/",
        flightOfferId: "e2e-live-upgrade",
        lastTicketingDate: null,
        outboundStops: 1,
        returnStops: 1,
        outboundDurationMin: 230,
        returnDurationMin: 245,
        carrier: "WestJet",
      },
    });
  });
}

test("Check flight does not flash fare-source copy while the live quote loads", async ({
  page,
}) => {
  let releaseLive!: () => void;
  const liveReleased = new Promise<void>((resolve) => {
    releaseLive = resolve;
  });
  await holdLiveQuote(page, liveReleased);
  const { depart, returning } = farTripDates();

  await page.goto(checkFlightUrl(depart, returning), {
    waitUntil: "domcontentloaded",
  });

  const priceCard = page.locator("main [aria-busy]").filter({
    hasText: /cheapest round-trip/i,
  });
  await expect(page.getByText(/CAD\s+612/)).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText(/cheapest round-trip/i)).toBeVisible();
  await expect(page.getByText("Sample price")).toBeVisible();
  await expect(page.getByText("Typical CAD $900")).toBeVisible();
  await expect(page.getByText("32% below typical")).toBeVisible();
  await expect(page.getByText("Price checked 2h ago")).toBeVisible();

  const before = await priceCard.boundingBox();
  expect(before).not.toBeNull();

  for (const pattern of FARE_SOURCE_FLASH) {
    await expect(page.getByText(pattern)).toHaveCount(0);
  }

  const spinner = page.getByRole("status", { name: /loading/i });
  await expect(spinner).toBeVisible();

  releaseLive();

  await expect(page.getByText(/CAD\s+498/)).toBeVisible({ timeout: 15_000 });
  await expect(spinner).toHaveCount(0);

  for (const pattern of FARE_SOURCE_FLASH) {
    await expect(page.getByText(pattern)).toHaveCount(0);
  }

  const after = await priceCard.boundingBox();
  expect(after).not.toBeNull();
  // Banner used to sit above the card (~60px). The card top must stay put
  // when the live quote replaces the deals fare.
  expect(Math.abs((after!.y ?? 0) - (before!.y ?? 0))).toBeLessThan(8);
});

test("Check flight with no deals handoff uses a quiet skeleton, not a sentence", async ({
  page,
}) => {
  let releaseLive!: () => void;
  const liveReleased = new Promise<void>((resolve) => {
    releaseLive = resolve;
  });
  await holdLiveQuote(page, liveReleased);
  const { depart, returning } = farTripDates();

  const params = new URLSearchParams({
    origin: "YUL",
    destination: "POP",
    depart,
    return: returning,
    currency: "CAD",
    spot: "cabarete",
  });
  await page.goto(`/flights?${params.toString()}`, {
    waitUntil: "domcontentloaded",
  });

  await expect(
    page.locator('[aria-busy="true"][aria-label="Searching flights"]'),
  ).toBeVisible({
    timeout: 15_000,
  });
  await expect(page.getByText("Searching flights...")).toBeVisible();
  for (const pattern of FARE_SOURCE_FLASH) {
    await expect(page.getByText(pattern)).toHaveCount(0);
  }

  releaseLive();
  await expect(page.getByText(/CAD\s+498/)).toBeVisible({ timeout: 15_000 });
  for (const pattern of FARE_SOURCE_FLASH) {
    await expect(page.getByText(pattern)).toHaveCount(0);
  }
});
