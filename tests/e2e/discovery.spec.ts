import { expect, test } from "@playwright/test";

test("the public homepage exposes trip discovery", async ({ page }) => {
  await page.goto("/");
  await expect(page).not.toHaveURL(/\/login/);
  await expect(page.getByRole("heading", { name: /best wind for your money/i })).toBeVisible();
  await expect(page.getByRole("button", { name: /find deals/i })).toBeVisible();
});

test("deal sorting controls use literal labels", async ({ page }) => {
  await page.goto("/deals?date_mode=flex&trip_len=7");
  await expect(page.getByRole("heading", { name: /best wind deals/i })).toBeVisible();

  const bestValue = page.getByRole("button", { name: /best value/i });
  const mostWind = page.getByRole("button", { name: /most wind/i });
  const lowestFare = page.getByRole("button", { name: /lowest fare/i });
  await expect(bestValue).toBeVisible();
  await expect(mostWind).toBeVisible();
  await expect(lowestFare).toBeVisible();

  await lowestFare.click();
  await expect(lowestFare).toHaveClass(/bg-primary/);
});

test("keyboard users can skip repeated navigation", async ({ page }) => {
  await page.goto("/");
  await page.keyboard.press("Tab");
  const skip = page.getByRole("link", { name: /skip to main content/i });
  await expect(skip).toBeFocused();
  await skip.press("Enter");
  await expect(page.locator("#main-content")).toBeFocused();
});
