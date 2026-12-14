import { expect, test } from "@playwright/test";

test("homepage trending is in the first HTML without a loading bar", async ({
  request,
}) => {
  const res = await request.get("/");
  expect(res.ok()).toBeTruthy();
  const html = await res.text();

  expect(html).toContain("Trending Spots");
  expect(html).toContain("Worldwide Wind");
  expect(html).toContain('data-trending-source="today"');
  expect(html).not.toMatch(/Loading trending/i);
  expect(html).not.toContain("Preparing wind data");
  expect(html).not.toMatch(/role="progressbar"/);
  expect(html).not.toContain("Historical avg");
  expect(html).not.toContain("Worldwide Historical Wind");
  expect(html).not.toMatch(/Best:\s/);

  const hasCards = /Check spot/i.test(html);
  const empty = html.includes("No spots at 10 knots or more today.");
  // Local/CI `next dev` seeds snapshot fixtures when wind L2 is empty.
  expect(hasCards).toBeTruthy();
  expect(empty).toBeFalsy();
  expect(html).toMatch(/Check flights/i);
  const kts = [...html.matchAll(/data-trending-kts="(\d+)"/g)].map((m) =>
    Number(m[1]),
  );
  expect(kts.length).toBeGreaterThan(0);
  expect(kts.every((n) => n >= 10)).toBeTruthy();
});

test("trending cards paint even if /api/trending never returns", async ({
  page,
}) => {
  await page.route("**/api/trending**", () => new Promise(() => {}));

  await page.goto("/");
  const trending = page.locator('[data-trending-source="today"]');
  await expect(trending.getByRole("heading", { name: "Trending Spots" })).toBeVisible();
  await expect(trending.getByText("Historical avg")).toHaveCount(0);
  await expect(trending.getByText(/^Best:/)).toHaveCount(0);
  await expect(page.getByRole("progressbar")).toHaveCount(0);

  const cards = trending.locator("[data-trending-kts]");
  await expect(cards.first()).toBeVisible({ timeout: 30_000 });
  await expect(trending.getByText("No spots at 10 knots or more today.")).toHaveCount(0);
  await expect(trending.getByText(/Water:/).first()).toBeVisible();
  await expect(trending.locator("img").first()).toBeVisible();
  const cardCount = await cards.count();
  expect(cardCount).toBeGreaterThan(0);
  for (let i = 0; i < cardCount; i++) {
    const kts = Number(await cards.nth(i).getAttribute("data-trending-kts"));
    expect(kts).toBeGreaterThanOrEqual(10);
  }
});

test("restores flight and spot links before the rider edits a saved trip", async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem("kite_search_filters", JSON.stringify({
      dateMode: "fixed", departDate: "2099-03-11", returnDate: "2099-03-18",
    }));
  });
  await page.goto("/?origin=YUL");
  const card = page.locator("[data-trending-card]").first();
  await expect(card.locator("[data-trending-cta=spot]")).toHaveAttribute(
    "href", /origin=YUL&depart=2099-03-11&return=2099-03-18/,
  );
  await expect(card.locator("[data-trending-cta=flights]")).toHaveAttribute(
    "href", /\/yul\/[^/]+\/990311\/990318\/|origin=yul.*outboundDate=2099-03-11.*inboundDate=2099-03-18/,
  );
});
