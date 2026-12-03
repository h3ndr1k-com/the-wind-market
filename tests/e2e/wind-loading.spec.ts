import { expect, test } from "@playwright/test";

function hourlyFixture() {
  return Array.from({ length: 14 * 24 }, (_, i) => {
    const date = new Date();
    date.setDate(date.getDate() + Math.floor(i / 24));
    const hour = i % 24;
    const riding = hour >= 9 && hour < 15;
    return {
      time: `${date.toISOString().slice(0, 10)}T${String(hour).padStart(2, "0")}:00`,
      isDay: hour >= 6 && hour < 18,
      windSpeedKts: riding ? 18 : 6,
      gustSpeedKts: riding ? 20 : 8,
      windDirectionDeg: 90,
      seaTempC: 17.4,
    };
  });
}

// BUG_REVIEW B: tiles show a loading state instead of "—" while the forecast
// is on its way, and the Water tile reads seaTempC from /api/wind.
test("wind page tiles load with a skeleton, then show water temp", async ({ page }) => {
  let releaseWind!: () => void;
  const windHeld = new Promise<void>((resolve) => {
    releaseWind = resolve;
  });
  await page.route("**/api/wind?**", async (route) => {
    await windHeld;
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ forecasts: { adicora: hourlyFixture() } }),
    });
  });

  await page.goto("/wind?spot=adicora");
  await expect(page.getByTestId("wind-tiles-loading")).toBeVisible();
  await expect(page.getByText("Avg wind")).toHaveCount(0);

  releaseWind();
  await expect(page.getByTestId("wind-tiles-loading")).toHaveCount(0);
  await expect(page.getByText("17°C")).toBeVisible();
});
