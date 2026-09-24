import { expect, test } from "@playwright/test";

test("homepage trending is in the first HTML without a loading bar", async ({
  request,
}) => {
  const res = await request.get("/");
  expect(res.ok()).toBeTruthy();
  const html = await res.text();

  expect(html).toContain("Trending Spots");
  expect(html).toContain("Worldwide Wind");
  expect(html).toContain("data-trending-source=\"today\"");
  expect(html).toMatch(/Check spot/i);
  expect(html).toMatch(/Check flights/i);
  expect(html).not.toMatch(/Loading trending/i);
  expect(html).not.toContain("Preparing wind data");
  expect(html).not.toMatch(/role="progressbar"/);
  expect(html).not.toContain("Historical avg");
  expect(html).not.toContain("Worldwide Historical Wind");
  expect(html).not.toMatch(/Best:\s/);
});

test("trending cards paint even if /api/trending never returns", async ({
  page,
}) => {
  await page.route("**/api/trending**", () => new Promise(() => {}));

  await page.goto("/");
  const trending = page.locator('[data-trending-source="today"]');
  await expect(trending.getByRole("heading", { name: "Trending Spots" })).toBeVisible();
  await expect(trending.getByText(/Water:/).first()).toBeVisible();
  await expect(trending.getByText("Historical avg")).toHaveCount(0);
  await expect(trending.getByText(/^Best:/)).toHaveCount(0);
  await expect(page.getByRole("progressbar")).toHaveCount(0);
  await expect(trending.locator("img").first()).toBeVisible();
});
