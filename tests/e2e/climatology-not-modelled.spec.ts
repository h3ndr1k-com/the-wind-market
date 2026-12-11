import { expect, test } from "@playwright/test";

// Lake, river and gorge spots carry a "not modelled" mark: the ~9 km wind
// model cannot resolve their local thermals. Ranking is unchanged.

test("/spots caption names the 8-year climatology and marks lake spots", async ({ page }) => {
  await page.goto("/spots?country=Switzerland&month=6", { waitUntil: "domcontentloaded" });
  await expect(page.getByText(/ranked by July wind \(8-year climatology\)/)).toBeVisible();
  await expect(
    page.locator("a[href^='/spots/silvaplana-swiss?'] [data-wind-not-modelled]"),
  ).toHaveText("Not modelled");

  await page.goto("/spots?country=Dominican%20Republic&month=0", { waitUntil: "domcontentloaded" });
  await expect(page.locator("a[href^='/spots/cabarete?']")).toBeVisible();
  await expect(page.locator("[data-wind-not-modelled]")).toHaveCount(0);
});

test("spot page explains why a gorge spot is not modelled", async ({ page }) => {
  await page.goto("/spots/hood-river-event-site", { waitUntil: "domcontentloaded" });
  // The chart is a client-only dynamic import; the dev server compiles it on
  // first request, so allow longer than the default 5 s.
  await expect(page.locator("p[data-wind-not-modelled]")).toContainText(
    "Wind not modelled: this is a gorge spot",
    { timeout: 20_000 },
  );
  await expect(page.getByText(/Based on 8 years \(2017–2024\) of Open-Meteo data/)).toBeVisible();
});
