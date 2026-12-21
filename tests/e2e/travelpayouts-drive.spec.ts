import { expect, test, type Page } from "@playwright/test";

const DRIVE_URL = "https://emrldco.com/NTMxNDY1.js?t=531465";
const SENTINEL = "__tpDriveSentinel";

async function stubDriveScript(page: Page) {
  let requests = 0;
  await page.route("https://emrldco.com/**", async (route) => {
    if (route.request().url() === DRIVE_URL) requests += 1;
    // The mocked vendor script installs a sentinel when it runs.
    await route.fulfill({
      contentType: "application/javascript",
      body: `window.${SENTINEL} = true;`,
    });
  });
  return { requestCount: () => requests };
}

async function setOptIn(page: Page, value: "allow" | "decline") {
  await page.addInitScript(
    (v: string) => {
      localStorage.setItem("kite_tp_drive", v);
    },
    value,
  );
}

async function sentinelVisible(page: Page) {
  return page.evaluate(
    (name) => Boolean((window as unknown as Record<string, unknown>)[name]),
    SENTINEL,
  );
}

test("Drive stays unloaded until the visitor opts in", async ({ page }) => {
  const req = await stubDriveScript(page);
  await page.goto("/blog", { waitUntil: "load" });
  await expect(
    page.getByRole("dialog", { name: "Travelpayouts Drive consent" }),
  ).toBeVisible();
  await expect(page.locator(`head script[src="${DRIVE_URL}"]`)).toHaveCount(0);
  expect(req.requestCount()).toBe(0);
});

test("Allowing the opt-in loads the Drive script once", async ({ page }) => {
  const req = await stubDriveScript(page);
  await page.goto("/blog", { waitUntil: "load" });
  await page.getByRole("button", { name: "Allow", exact: true }).click();
  await expect(page.locator(`head script[src="${DRIVE_URL}"]`)).toHaveCount(1);
  await expect.poll(() => req.requestCount()).toBe(1);
  expect(req.requestCount()).toBe(1);
  await expect.poll(() => sentinelVisible(page)).toBe(true);
});

test("Declining keeps Drive unloaded", async ({ page }) => {
  const req = await stubDriveScript(page);
  await page.goto("/blog", { waitUntil: "load" });
  await page.getByRole("button", { name: "Decline", exact: true }).click();
  await expect(page.locator(`head script[src="${DRIVE_URL}"]`)).toHaveCount(0);
  expect(req.requestCount()).toBe(0);
  await expect(
    page.getByRole("button", { name: "Change my decision" }),
  ).toBeVisible();
});

test("A saved opt-in auto-loads Drive on a fresh public page", async ({ page }) => {
  const req = await stubDriveScript(page);
  await setOptIn(page, "allow");
  await page.goto("/blog", { waitUntil: "load" });
  await expect(page.locator(`head script[src="${DRIVE_URL}"]`)).toHaveCount(1);
  await expect.poll(() => req.requestCount()).toBe(1);
  expect(req.requestCount()).toBe(1);
});

test("No Drive on auth routes even with opt-in", async ({ page }) => {
  const req = await stubDriveScript(page);
  await setOptIn(page, "allow");
  await page.goto("/login", { waitUntil: "load" });
  await expect(page.locator(`head script[src="${DRIVE_URL}"]`)).toHaveCount(0);
  expect(req.requestCount()).toBe(0);
});

test("No Drive for a signed-in session", async ({ page }) => {
  const req = await stubDriveScript(page);
  await setOptIn(page, "allow");
  await page.context().addCookies([
    { name: "sb-abc123-auth-token", value: "x", url: "http://127.0.0.1:3000" },
  ]);
  await page.goto("/blog", { waitUntil: "load" });
  await expect(page.locator(`head script[src="${DRIVE_URL}"]`)).toHaveCount(0);
  expect(req.requestCount()).toBe(0);
});

test("No Drive when the URL hash or query carries auth tokens", async ({ page }) => {
  const req = await stubDriveScript(page);
  await setOptIn(page, "allow");
  await page.goto(`/blog#access_token=abc&refresh_token=def`, { waitUntil: "load" });
  await expect(page.locator(`head script[src="${DRIVE_URL}"]`)).toHaveCount(0);
  expect(req.requestCount()).toBe(0);
  await page.goto(`/blog?access_token=abc&refresh_token=def`, { waitUntil: "load" });
  await expect(page.locator(`head script[src="${DRIVE_URL}"]`)).toHaveCount(0);
  expect(req.requestCount()).toBe(0);
});

test("Withdrawal stops future loads", async ({ page }) => {
  const req = await stubDriveScript(page);
  await page.goto("/blog", { waitUntil: "load" });
  await page.getByRole("button", { name: "Allow", exact: true }).click();
  await expect(page.locator(`head script[src="${DRIVE_URL}"]`)).toHaveCount(1);
  await expect.poll(() => req.requestCount()).toBe(1);
  await page.getByRole("button", { name: "Withdraw Travelpayouts Drive", exact: true }).click();
  // Withdrawal revokes via a hard reload: the script must disappear.
  await expect(page.locator(`head script[src="${DRIVE_URL}"]`)).toHaveCount(0);
  await expect.poll(() => sentinelVisible(page)).toBe(false);
  expect(req.requestCount()).toBe(1);
  await expect(
    page.getByRole("button", { name: "Change my decision" }),
  ).toBeVisible();
});

test("One load per public document", async ({ page }) => {
  const req = await stubDriveScript(page);
  await setOptIn(page, "allow");
  await page.goto("/blog", { waitUntil: "load" });
  await expect(page.locator(`head script[src="${DRIVE_URL}"]`)).toHaveCount(1);
  await expect.poll(() => req.requestCount()).toBe(1);
  expect(req.requestCount()).toBe(1);
});

test("The vendor sentinel disappears when the route becomes non-eligible", async ({ page }) => {
  const req = await stubDriveScript(page);
  await setOptIn(page, "allow");
  // Count main-frame document loads.
  await page.addInitScript(() => {
    try {
      sessionStorage.setItem("__tpDocLoads", String((Number(sessionStorage.getItem("__tpDocLoads") || 0)) + 1));
    } catch {}
  });
  await page.goto("/blog", { waitUntil: "load" });
  await expect(page.locator(`head script[src="${DRIVE_URL}"]`)).toHaveCount(1);
  await expect.poll(() => req.requestCount()).toBe(1);
  await expect.poll(() => sentinelVisible(page)).toBe(true);
  // Clicking a link to an account route (/favorites) must be a full
  // (main-frame) navigation, so the new document never runs Drive.
  await page.getByRole("link", { name: "Favorites" }).click();
  await expect(page.locator(`head script[src="${DRIVE_URL}"]`)).toHaveCount(0);
  await expect.poll(() => sentinelVisible(page)).toBe(false);
  expect(
    await page.evaluate(() => Number(sessionStorage.getItem("__tpDocLoads") || 0)),
  ).toBe(2);
  expect(req.requestCount()).toBe(1);
  // Going back returns to the Drive-enabled blog document, where Drive
  // loads again (opt-in was "allow").
  await page.goBack();
  await expect.poll(() => sentinelVisible(page)).toBe(true);
  await expect(page.locator(`head script[src="${DRIVE_URL}"]`)).toHaveCount(1);
  expect(req.requestCount()).toBe(2);
});

test("Change my decision restores the consent banner after a decline", async ({ page }) => {
  const req = await stubDriveScript(page);
  await page.goto("/blog", { waitUntil: "load" });
  await page.getByRole("button", { name: "Decline", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "Change my decision" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Change my decision", exact: true }).click();
  await expect(
    page.getByRole("dialog", { name: "Travelpayouts Drive consent" }),
  ).toBeVisible();
  expect(req.requestCount()).toBe(0);
});

test("Unknown routes retain the branded 404", async ({ page }) => {
  for (const path of ["/does-not-exist", "/blog/does-not-exist"]) {
    const response = await page.goto(path);
    expect(response?.status()).toBe(404);
    await expect(page.getByRole("heading", { name: "Zero knots here!" })).toBeVisible();
  }
});
