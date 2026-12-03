import { expect, test } from "@playwright/test";

// Flexible-date search is on hold (src/lib/feature-flags.ts). These cover the
// specific-dates-only flow and the beyond-forecast climatology fallback.

function ymd(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

test("bare /deals asks for dates and makes no wind or flight calls", async ({ page }) => {
  const providerCalls: string[] = [];
  page.on("request", (req) => {
    if (/\/api\/(flights|wind)/.test(req.url())) providerCalls.push(req.url());
  });

  await page.goto("/deals?from=YUL&months=Jan&trip_len=7", { waitUntil: "domcontentloaded" });
  const form = page.getByTestId("pick-dates");
  await expect(form).toBeVisible({ timeout: 15_000 });
  await expect(page.getByRole("heading", { name: /when are you going/i })).toBeVisible();
  await page.waitForLoadState("networkidle");
  expect(providerCalls).toEqual([]);

  const depart = new Date();
  depart.setDate(depart.getDate() + 30);
  // The date can land before the form hydrates (Find Deals then stays
  // disabled): refill until the hydrated form accepts it.
  const findDeals = form.getByRole("button", { name: /find deals/i });
  await expect(async () => {
    await form.locator('input[type="date"]').first().fill(ymd(depart));
    await expect(findDeals).toBeEnabled({ timeout: 1_000 });
  }).toPass({ timeout: 20_000 });
  await findDeals.click();

  // Flex-only params are dropped, the origin is kept, return defaults to +7.
  await expect(page).toHaveURL(/depart=/, { timeout: 15_000 });
  const url = new URL(page.url());
  expect(url.searchParams.get("from")).toBe("YUL");
  expect(url.searchParams.get("months")).toBeNull();
  expect(url.searchParams.get("trip_len")).toBeNull();
  const ret = new Date(depart);
  ret.setDate(ret.getDate() + 7);
  expect(url.searchParams.get("return")).toBe(ymd(ret));
});

test("homepage Find Deals without dates opens the date picker, with no Flexible tab", async ({
  page,
}) => {
  await page.addInitScript(() => localStorage.removeItem("kite_search_filters"));
  await page.goto("/", { waitUntil: "domcontentloaded" });
  await expect(page.locator('[data-search-ready="true"]')).toBeVisible({ timeout: 15_000 });
  await page.getByRole("button", { name: /find deals/i }).filter({ visible: true }).click();

  const dialog = page.getByRole("dialog", { name: /choose dates/i });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole("button", { name: /^flexible$/i })).toHaveCount(0);
  await expect(page).not.toHaveURL(/\/deals/);
});

test("fixed dates past the forecast show Central America on typical wind", async ({ page }) => {
  // Next January 2–9 at least 15 days out — past the 14-day live forecast,
  // in the Central America trade-wind season.
  const now = new Date();
  let year = now.getFullYear() + (now.getMonth() === 0 ? 0 : 1);
  if (new Date(year, 0, 2).getTime() - now.getTime() < 15 * 86_400_000) year += 1;
  const depart = ymd(new Date(year, 0, 2));
  const ret = ymd(new Date(year, 0, 9));

  await page.goto(
    `/deals?from=YUL&date_mode=fixed&depart=${depart}&return=${ret}&dest_type=region&dest=${encodeURIComponent("Central America")}&min_wind=12`,
    { waitUntil: "domcontentloaded" },
  );
  await expect(page.getByTestId("climatology-banner")).toBeVisible({ timeout: 90_000 });
  await expect(page.getByTestId("climatology-banner")).toContainText(/typical january wind/i);
  await expect(page.getByText(/no wind data available/i)).toHaveCount(0);
});

function daysFromNow(n: number): string {
  const d = new Date();
  d.setDate(d.getDate() + n);
  return ymd(d);
}

test("a trip departing exactly 14 days out uses typical wind, not an outage error", async ({
  page,
}) => {
  // forecast_days=14 covers today..today+13: day 14 has no forecast at all.
  await page.goto(
    `/deals?from=YUL&date_mode=fixed&depart=${daysFromNow(14)}&return=${daysFromNow(21)}&dest_type=region&dest=${encodeURIComponent("Central America")}`,
    { waitUntil: "domcontentloaded" },
  );
  await expect(page.getByTestId("climatology-banner")).toBeVisible({ timeout: 90_000 });
  await expect(page.getByText(/temporarily unavailable/i)).toHaveCount(0);
  await expect(page.getByText(/no wind data available/i)).toHaveCount(0);
});

test("an in-forecast trip falls back to typical wind when the forecast fails", async ({
  page,
}) => {
  await page.route("**/api/wind?**", (route) => route.fulfill({ status: 503, body: "{}" }));
  await page.goto(
    `/deals?from=YUL&date_mode=fixed&depart=${daysFromNow(5)}&return=${daysFromNow(12)}`,
    { waitUntil: "domcontentloaded" },
  );
  const banner = page.getByTestId("climatology-banner");
  await expect(banner).toBeVisible({ timeout: 90_000 });
  await expect(banner).toContainText(/live forecast is unavailable/i);
  await expect(page.getByText(/forecast service temporarily unavailable/i)).toHaveCount(0);
});

function nextJanuaryUrl(extra = "") {
  // Next January 3–10, past the live forecast: typical wind + temperature.
  const now = new Date();
  let year = now.getFullYear() + (now.getMonth() === 0 ? 0 : 1);
  if (new Date(year, 0, 3).getTime() - now.getTime() < 15 * 86_400_000) year += 1;
  return `/deals?from=YUL&date_mode=fixed&depart=${ymd(new Date(year, 0, 3))}&return=${ymd(new Date(year, 0, 10))}${extra}`;
}

// BUG_REVIEW D, owner decision: wind first. Warm trips used to form a tier
// above every cold one, which forced all four Canary destinations onto the
// first January page (El Médano at 1.8 h/day, 0 stars) ahead of windier cold
// spots. Now the page is filled by wind, and below-bar spots are dropped.
test("winter Europe search ranks by wind, not warm-first", async ({ page }) => {
  await page.goto(nextJanuaryUrl("&dest_type=region&dest=Europe"), {
    waitUntil: "domcontentloaded",
  });
  const cards = page.locator("[data-deal-rank]");
  await expect(cards.first()).toBeVisible({ timeout: 90_000 });
  const rows = await cards.evaluateAll((els) =>
    els.map((el) => ({
      cold: el.querySelector(".cold-tag") != null,
      text: el.textContent ?? "",
    })),
  );
  expect(rows.length).toBeGreaterThan(0);
  // Below the 2 h/day in-season bar: never a result.
  expect(rows.some((r) => r.text.includes("El Médano"))).toBe(false);
  // Warm trips are not padded onto the page ahead of windier cold ones.
  expect(rows.filter((r) => !r.cold).length).toBeLessThan(4);
  expect(rows[0].cold).toBe(true);
});

test("Hide cold spots still removes cold trips in winter", async ({ page }) => {
  const cards = page.locator("[data-deal-rank]");
  await page.goto(nextJanuaryUrl("&warm=1"), { waitUntil: "domcontentloaded" });
  await expect(cards.first()).toBeVisible({ timeout: 90_000 });
  await expect(page.locator(".cold-tag")).toHaveCount(0);
});

