import { expect, test } from "@playwright/test";

const completedProfile = {
  name: "Hendrik",
  homeAirport: "YUL",
  email: "test@example.com",
  completedAt: "2026-01-01T00:00:00.000Z",
  preferences: { currency: "CAD" },
  gear: [],
  notifications: { channels: ["email"], watchSpotIds: [], watchAirport: "", windThresholdKts: 18, windThresholdPct: 60, maxFlightPriceUsd: null, alertWind: false, alertFlight: false, alertWindValue: false, minWindValueStars: 4 },
};

test("completed profile never shows the complete-profile banner after auth resolves", async ({
  page,
}) => {
  await page.addInitScript((profile) => {
    localStorage.setItem("kite_user_profile", JSON.stringify(profile));
  }, completedProfile);

  await page.route("**/api/auth/me", async (route) => {
    await route.fulfill({
      json: {
        user: { id: "e2e-user", email: completedProfile.email },
        access_token: "test-access",
        refresh_token: "test-refresh",
      },
    });
  });

  await page.route("**/api/profile/load", async (route) => {
    await route.fulfill({
      json: {
        profile: {
          user_id: "e2e-user",
          email: completedProfile.email,
          display_name: completedProfile.name,
          home_airport: completedProfile.homeAirport,
          completed_at: completedProfile.completedAt,
          preferences: completedProfile.preferences,
        },
      },
    });
  });

  await page.goto("/deals?from=YUL", { waitUntil: "domcontentloaded" });

  await expect(page.getByText(/complete your profile/i)).toHaveCount(0, {
    timeout: 15_000,
  });
  await expect(page.locator("html")).not.toHaveAttribute(
    "data-profile-banner",
    "true",
    { timeout: 15_000 },
  );
});

test("incomplete profile still shows the banner once mounted", async ({
  page,
}) => {
  await page.route("**/api/auth/me", async (route) => {
    await route.fulfill({ json: { user: null, access_token: null, refresh_token: null } });
  });

  await page.goto("/deals?from=YUL", { waitUntil: "domcontentloaded" });

  await expect(page.getByRole("status")).toContainText(/welcome.*your profile/i, {
    timeout: 15_000,
  });
});

const signedOut = { json: { user: null, access_token: null, refresh_token: null } };
const navButton = (page: import("@playwright/test").Page) =>
  page.getByRole("navigation").getByRole("link", { name: "Complete profile" });

const observeProfilePrompt = (page: import("@playwright/test").Page) =>
  page.addInitScript(() => {
    let writes = 0;
    const observer = new MutationObserver((records) => {
      writes += records.filter((record) => record.target === document.documentElement).length;
      if (writes < 2) return;
      document.documentElement.dataset.testProfilePromptReady = "true";
      observer.disconnect();
    });
    observer.observe(document, {
      subtree: true,
      attributes: true,
      attributeFilter: ["data-profile-prompt"],
    });
  });

test("a new visitor is welcomed on two visits, then keeps only the nav button", async ({ context }) => {
  await context.route("**/api/auth/me", (route) => route.fulfill(signedOut));
  const welcomed = async (page: import("@playwright/test").Page, url: string, label: string) => {
    await page.goto(url, { waitUntil: "domcontentloaded" });
    await expect(page.getByRole("status"), label).toContainText(/welcome/i, { timeout: 15_000 });
    await expect(navButton(page)).toHaveCount(0);
  };
  // Pretend the last visit ended over 30 minutes ago.
  const endVisit = (page: import("@playwright/test").Page) =>
    page.evaluate(() =>
      localStorage.setItem("kite_profile_welcome_last", String(Date.now() - 31 * 60 * 1000)),
    );

  const page = await context.newPage();
  await welcomed(page, "/deals?from=YUL", "visit 1");
  await page.evaluate(() => {
    localStorage.setItem("kite_profile_welcome_last", String(Date.now() - 29 * 60 * 1000));
    document.documentElement.dataset.testVisit = "active";
  });
  // In-app navigation keeps the visit open and does not count it again.
  await page.getByRole("link", { name: "Blog", exact: true }).press("Enter");
  await expect(page).toHaveURL(/\/blog/, { timeout: 15_000 });
  await expect(page.locator("html")).toHaveAttribute("data-test-visit", "active");
  await expect(page.getByRole("status").filter({ hasText: /welcome/i })).toBeVisible({ timeout: 15_000 });
  await expect
    .poll(() => page.evaluate(() => Date.now() - Number(localStorage.getItem("kite_profile_welcome_last"))))
    .toBeLessThan(60_000);
  // A second tab inside the same visit is not a new visit.
  const tab = await context.newPage();
  await welcomed(tab, "/deals?from=YUL", "visit 1, new tab");
  expect(await tab.evaluate(() => localStorage.getItem("kite_profile_welcome_visits"))).toBe("1");
  await endVisit(tab);
  await tab.close();

  await welcomed(page, "/deals?from=YUL", "visit 2");
  await endVisit(page);

  await observeProfilePrompt(page);
  await page.goto("/deals?from=YUL", { waitUntil: "domcontentloaded" });
  // Set before paint by the head script, so the nav never shifts on hydration.
  await expect(page.locator("html")).toHaveAttribute("data-profile-prompt", "button");
  await expect(navButton(page)).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText(/welcome/i)).toHaveCount(0);
  await expect(page.locator("html")).not.toHaveAttribute("data-profile-banner", "true");
  // The inline script writes the prompt first. The provider writes it again when ready.
  await expect(page.locator("html")).toHaveAttribute("data-test-profile-prompt-ready", "true");
  await navButton(page).click();
  await expect(page).toHaveURL(/\/(profile|login)/, { timeout: 15_000 });
});

test("the Set up button sits below the wordmark on narrow phones", async ({ page, isMobile }) => {
  test.skip(!isMobile, "Narrow phone layout");
  await page.route("**/api/auth/me", (route) => route.fulfill(signedOut));
  await page.addInitScript(() => localStorage.setItem("kite_profile_welcome_visits", "2"));
  await page.setViewportSize({ width: 375, height: 667 });
  await page.goto("/deals?from=YUL", { waitUntil: "domcontentloaded" });
  await page.evaluate(() => document.fonts.ready.then(() => undefined));

  const wordmark = page.getByText("Wind Market", { exact: true }).filter({ visible: true });
  const button = navButton(page);
  await expect(button).toBeVisible();
  await expect(page.getByRole("heading", { level: 1 }).first()).toBeVisible();
  for (const width of [320, 375, 412]) {
    await page.setViewportSize({ width, height: 667 });
    const layout = await wordmark.evaluate((label) => {
      const nav = label.closest("nav")!;
      const wordmark = label.parentElement!;
      const setup = nav.querySelector(".profile-prompt-button")!;
      return {
        wordmarkWidth: wordmark.clientWidth,
        textWidth: wordmark.scrollWidth,
        lower: setup.getBoundingClientRect().top >= wordmark.getBoundingClientRect().bottom,
        contentPadding: Number.parseFloat(getComputedStyle(document.getElementById("main-content")!).paddingTop),
        navHeight: nav.getBoundingClientRect().height,
      };
    });
    expect(layout.wordmarkWidth, `${width}px wordmark`).toBeGreaterThanOrEqual(layout.textWidth);
    expect(layout.lower, `${width}px button placement`).toBe(width < 400);
    expect(layout.contentPadding, `${width}px header clearance`).toBe(layout.navHeight - 64);
  }
  await page.setViewportSize({ width: 375, height: 667 });
  await page.screenshot({ path: test.info().outputPath("small-phone-setup.png") });
  await expect(button).toHaveAttribute("href", "/profile");
  await button.click({ trial: true });
});

test("the setup row leaves no gap on pages without the main nav", async ({ page, isMobile }) => {
  test.skip(!isMobile, "Narrow phone layout");
  await page.route("**/api/auth/me", (route) => route.fulfill(signedOut));
  await page.addInitScript(() => localStorage.setItem("kite_profile_welcome_visits", "2"));
  await page.setViewportSize({ width: 320, height: 667 });
  await page.goto("/guides", { waitUntil: "domcontentloaded" });
  await expect(page.getByRole("heading", { name: "Guides", exact: true })).toBeVisible();
  await expect(page.locator("html")).toHaveAttribute("data-profile-prompt", "button");
  await expect(page.locator("#main-content")).toHaveCSS("padding-top", "0px");
});
