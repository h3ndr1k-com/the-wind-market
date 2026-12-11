import { expect, test } from "@playwright/test";

// The /spots month list marks spots whose average sea temperature that month
// is below 15 °C (cold) or 10 °C (very cold). Badge only; ranking unchanged.

test("January list marks cold-water spots and leaves warm ones alone", async ({ page }) => {
  await page.goto("/spots?country=Germany&month=0", { waitUntil: "domcontentloaded" });
  const sylt = page.locator("a[href^='/spots/sylt?']");
  await expect(sylt.locator("[data-cold-water='very-cold']")).toHaveText(/Very cold water · \d+°C/);

  await page.goto("/spots?country=Dominican%20Republic&month=0", { waitUntil: "domcontentloaded" });
  await expect(page.locator("a[href^='/spots/cabarete?']")).toBeVisible();
  await expect(page.locator("[data-cold-water]")).toHaveCount(0);
});

test("same spot in August shows no badge", async ({ page }) => {
  await page.goto("/spots?country=Germany&month=7", { waitUntil: "domcontentloaded" });
  await expect(page.locator("a[href^='/spots/sylt?'] [data-cold-water]")).toHaveCount(0);
});
