import { expect, test } from "@playwright/test";

test("inbox loads while profile resolution is stalled", async ({ page }) => {
  test.skip(process.env.BYPASS_AUTH !== "true", "requires local auth bypass");
  let profileStarted = false;
  let inboxStarted = false;
  await page.route("**/api/auth/me", (route) =>
    route.fulfill({ json: { user: { id: "00000000-0000-4000-8000-000000000001" } } }),
  );
  await page.route("**/api/profile/load", () => {
    profileStarted = true;
    return new Promise(() => {});
  });
  await page.route("**/api/messages/conversations", (route) => {
    inboxStarted = true;
    return route.fulfill({ json: { data: [] } });
  });

  await page.goto("/messages");
  await expect.poll(() => profileStarted, { timeout: 20_000 }).toBe(true);
  await expect.poll(() => inboxStarted, { timeout: 2500 }).toBe(true);
  await expect(page.getByText("No conversations yet")).toBeVisible();
});
