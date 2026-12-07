import { expect, test } from "@playwright/test";

test("/spots title uses the real catalog size", async ({ page }) => {
  await page.goto("/spots", { waitUntil: "domcontentloaded" });
  await expect(page).toHaveTitle(/All Kite Spots — \d{3,}\+ Wind Destinations/);
  await expect(page).not.toHaveTitle(/450\+/);
});

test("a spot named after its country doesn't repeat it", async ({ page }) => {
  await page.goto("/spots/curacao", { waitUntil: "domcontentloaded" });
  await expect(page).toHaveTitle(/^Curacao — The Wind Market$/);
  await page.goto("/spots?q=curacao", { waitUntil: "domcontentloaded" });
  const card = page.locator('a[href^="/spots/curacao"]').filter({ hasText: "Curacao" }).first();
  await expect(card).toBeVisible();
  await expect(card).not.toContainText(/Curacao\s*Curacao/i);
});

test("Norderney is spelled correctly", async ({ page }) => {
  await page.goto("/spots/norderney", { waitUntil: "domcontentloaded" });
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Norderney");
});
