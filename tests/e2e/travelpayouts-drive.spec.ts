import { expect, test, type Page } from "@playwright/test";

const DRIVE_URL = "https://emrldco.com/NTMxNDY1.js?t=531465";

async function stubDriveScript(page: Page) {
  let requests = 0;
  await page.route("https://emrldco.com/**", async (route) => {
    if (route.request().url() === DRIVE_URL) requests += 1;
    await route.fulfill({ contentType: "application/javascript", body: "" });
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

test("Drive stays unloaded until the visitor opts in", async ({ page }) => {
  const req = await stubDriveScript(page);
  await page.goto("/", { waitUntil: "load" });
  await expect(
    page.getByRole("dialog", { name: "Travelpayouts Drive consent" }),
  ).toBeVisible();
  await expect(page.locator(`head script[src="${DRIVE_URL}"]`)).toHaveCount(0);
  expect(req.requestCount()).toBe(0);
});

test("Allowing the opt-in loads the Drive script once", async ({ page }) => {
  const req = await stubDriveScript(page);
  await page.goto("/", { waitUntil: "load" });
  await page.getByRole("button", { name: "Allow", exact: true }).click();
  await expect(page.locator(`head script[src="${DRIVE_URL}"]`)).toHaveCount(1);
  await expect.poll(() => req.requestCount()).toBe(1);
  expect(req.requestCount()).toBe(1);
});

test("Declining keeps Drive unloaded", async ({ page }) => {
  const req = await stubDriveScript(page);
  await page.goto("/", { waitUntil: "load" });
  await page.getByRole("button", { name: "Decline", exact: true }).click();
  await expect(page.locator(`head script[src="${DRIVE_URL}"]`)).toHaveCount(0);
  expect(req.requestCount()).toBe(0);
});

test("A saved opt-in auto-loads Drive on a fresh public page", async ({ page }) => {
  const req = await stubDriveScript(page);
  await setOptIn(page, "allow");
  await page.goto("/", { waitUntil: "load" });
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
  await page.goto("/", { waitUntil: "load" });
  await expect(page.locator(`head script[src="${DRIVE_URL}"]`)).toHaveCount(0);
  expect(req.requestCount()).toBe(0);
});

test("No Drive when the URL hash carries auth tokens", async ({ page }) => {
  const req = await stubDriveScript(page);
  await setOptIn(page, "allow");
  await page.goto(`/#access_token=abc&refresh_token=def`, { waitUntil: "load" });
  await expect(page.locator(`head script[src="${DRIVE_URL}"]`)).toHaveCount(0);
  expect(req.requestCount()).toBe(0);
});

test("Withdrawal stops future loads", async ({ page }) => {
  const req = await stubDriveScript(page);
  await page.goto("/", { waitUntil: "load" });
  await page.getByRole("button", { name: "Allow", exact: true }).click();
  await expect(page.locator(`head script[src="${DRIVE_URL}"]`)).toHaveCount(1);
  await expect.poll(() => req.requestCount()).toBe(1);
  // The withdraw button can be covered by the profile welcome banner,
  // so click it via DOM to reach the React handler.
  await page.evaluate(() => {
    const btn = Array.from(document.querySelectorAll("button")).find((b) =>
      (b.textContent || "").includes("Withdraw Travelpayouts Drive"),
    );
    btn?.click();
  });
  expect(await page.evaluate(() => localStorage.getItem("kite_tp_drive"))).toBe("decline");
  await page.reload({ waitUntil: "load" });
  await expect(page.locator(`head script[src="${DRIVE_URL}"]`)).toHaveCount(0);
  expect(req.requestCount()).toBe(1);
});

test("One load per public document", async ({ page }) => {
  const req = await stubDriveScript(page);
  await setOptIn(page, "allow");
  await page.goto("/", { waitUntil: "load" });
  await expect(page.locator(`head script[src="${DRIVE_URL}"]`)).toHaveCount(1);
  await expect.poll(() => req.requestCount()).toBe(1);
  expect(req.requestCount()).toBe(1);
});
