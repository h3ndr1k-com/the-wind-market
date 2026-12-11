import { expect, test } from "@playwright/test";

// The forecast table's hour row is labelled "Time" (spot-local hours), not
// the internal term "Interval".

function windFixture(url: URL) {
  const hourly = Array.from({ length: 14 * 24 }, (_, i) => {
    const date = new Date();
    date.setDate(date.getDate() + Math.floor(i / 24));
    const hour = i % 24;
    return {
      time: `${date.toISOString().slice(0, 10)}T${String(hour).padStart(2, "0")}:00`,
      isDay: hour >= 6 && hour < 18,
      windSpeedKts: 15,
      gustSpeedKts: 18,
      windDirectionDeg: 90,
    };
  });
  return {
    forecasts: Object.fromEntries(
      (url.searchParams.get("spotIds") ?? "").split(",").map((id) => [id, hourly]),
    ),
  };
}

test("forecast hour row is labelled Time", async ({ page }) => {
  await page.route("**/api/**", async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname === "/api/wind") return route.fulfill({ json: windFixture(url) });
    return route.fulfill({ json: { user: null, reviews: [], riders: [], data: [] } });
  });
  await page.goto("/spots/cabarete", { waitUntil: "domcontentloaded" });
  const header = page.locator("table th", { hasText: /^\s*Time\s*$/ });
  await expect(header.first()).toBeVisible({ timeout: 60_000 });
  await expect(page.locator("table th", { hasText: /^\s*Interval\s*$/ })).toHaveCount(0);
});
