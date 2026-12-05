import { expect, test } from "@playwright/test";

test("a renamed spot slug answers a 301 to the new slug", async ({ request }) => {
  const res = await request.get("/spots/punta-tiburon-columbia", { maxRedirects: 0 });
  // Next answers permanent redirects with 308; search engines treat it like 301.
  expect([301, 308]).toContain(res.status());
  expect(res.headers()["location"]).toMatch(/\/spots\/punta-tiburon-colombia$/);
});

test("the old slug lands on the spot page", async ({ page }) => {
  await page.goto("/spots/punta-tiburon-columbia", { waitUntil: "domcontentloaded" });
  await expect(page).toHaveURL(/\/spots\/punta-tiburon-colombia$/);
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Punta Tiburón");
});

test("duplicate slugs are not redirected yet", async ({ request }) => {
  const res = await request.get("/spots/la-ventana-baja", { maxRedirects: 0 });
  expect(res.status()).toBe(200);
});
