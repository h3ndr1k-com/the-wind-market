import { expect, test } from "@playwright/test";

// /login is gated off when Supabase env is missing, so this runs against a
// dev server with a placeholder project (no real database):
//   NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:54321 \
//   NEXT_PUBLIC_SUPABASE_ANON_KEY=placeholder npm run dev
//   E2E_FAKE_SUPABASE=1 npx playwright test tests/e2e/login-loading.spec.ts
test.skip(
  !process.env.E2E_FAKE_SUPABASE,
  "needs a dev server started with placeholder Supabase env (see header)",
);

// BUG_REVIEW A: after a successful sign-in the button must stay
// "Signing in…" until the next page replaces the login page.
test("login keeps the loading state while the next page loads", async ({ page }) => {
  test.setTimeout(90_000);
  // Record every submit-button label change; sessionStorage survives the
  // navigation so the log can be read on the next page.
  await page.addInitScript(() => {
    if (location.pathname !== "/login") return;
    const log: string[] = [];
    const record = () => {
      const btn = document.querySelector("form button");
      const text = btn?.textContent?.trim() ?? "";
      if (text && log[log.length - 1] !== text) {
        log.push(text);
        sessionStorage.setItem("login-button-log", JSON.stringify(log));
      }
    };
    new MutationObserver(record).observe(document, {
      subtree: true,
      childList: true,
      characterData: true,
    });
  });
  await page.route("**/api/auth/signin", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ ok: true }),
    }),
  );
  // Hold the next page so the gap between sign-in and page swap is visible.
  await page.route(
    (url) => url.pathname === "/support",
    async (route) => {
      if (route.request().resourceType() === "document") {
        await new Promise((resolve) => setTimeout(resolve, 1500));
      }
      await route.continue();
    },
  );

  await page.goto("/login?from=/support");
  await page.locator('input[type="email"]').fill("rider@example.com");
  await page.locator('input[type="password"]').fill("correct-horse");
  await page.getByRole("button", { name: "Sign in →" }).click();
  await page.waitForURL("**/support");
  await page.waitForLoadState("load");

  const readLog = async () => {
    try {
      return await page.evaluate(() => sessionStorage.getItem("login-button-log"));
    } catch {
      return null; // context swapped mid-read (dev reload); poll again
    }
  };
  await expect.poll(readLog).not.toBeNull();
  const log = JSON.parse((await readLog()) ?? "[]") as string[];
  const signingAt = log.indexOf("Signing in…");
  expect(signingAt).toBeGreaterThanOrEqual(0);
  // Never flips back to an enabled "Sign in →" after a successful sign-in.
  expect(log.slice(signingAt)).toEqual(["Signing in…"]);
});
