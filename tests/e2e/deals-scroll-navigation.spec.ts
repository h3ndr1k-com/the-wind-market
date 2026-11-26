import { expect, test } from "@playwright/test";

const completedProfile = {
  name: "Offset Rider",
  homeAirport: "YUL",
  email: "offset@example.com",
  completedAt: "2026-01-01T00:00:00.000Z",
};

function seedProfile(withBanner: boolean) {
  return {
    profile: completedProfile,
    withBanner,
  };
}

for (const withBanner of [false, true]) {
  const label = withBanner ? "with" : "without";

  test(`Find Deals opens at the top and Back restores the home hero (${label} profile banner)`, async ({
    page,
  }) => {
    test.setTimeout(150_000);
    await page.addInitScript(({ profile, withBanner: showBanner }) => {
      if (showBanner) localStorage.removeItem("kite_user_profile");
      else localStorage.setItem("kite_user_profile", JSON.stringify(profile));
      // Flexible dates are on hold, so Find Deals needs specific dates.
      const ymd = (offset: number) => {
        const d = new Date();
        d.setDate(d.getDate() + offset);
        return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
      };
      localStorage.setItem(
        "kite_search_filters",
        JSON.stringify({ dateMode: "fixed", departDate: ymd(30), returnDate: ymd(37) }),
      );
    }, seedProfile(withBanner));

    await page.goto("/", { waitUntil: "domcontentloaded" });
    const homeHero = page.getByRole("heading", {
      name: /best wind for your money/i,
    });
    await expect(homeHero).toBeVisible({ timeout: 15_000 });
    await expect(page.locator('[data-search-ready="true"]')).toBeVisible({
      timeout: 15_000,
    });
    await page.evaluate(() => window.scrollTo(0, 0));

    const findDeals = page
      .getByRole("button", { name: /find deals/i })
      .filter({ visible: true });
    await expect(findDeals).toBeEnabled();
    await findDeals.click();
    await expect(page).toHaveURL(/\/deals\?.*depart=/, { timeout: 15_000 });

    const dealsHeading = page.locator("main h1").first();
    await expect(dealsHeading).toBeVisible({ timeout: 90_000 });

    const html = page.locator("html");
    if (withBanner) {
      await expect(html).toHaveAttribute("data-profile-banner", "true");
    } else {
      await expect(html).not.toHaveAttribute("data-profile-banner", "true");
    }

    // Give Next.js layout-router + any late focus/scroll a tick to settle.
    await page.evaluate(
      () =>
        new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))),
    );

    const deals = await page.evaluate(() => {
      const nav = document.querySelector("nav.fixed");
      const h1 = document.querySelector("main h1");
      return {
        headerBottom: nav ? nav.getBoundingClientRect().bottom : 0,
        headingTop: h1 ? h1.getBoundingClientRect().top : -1,
        headingBottom: h1 ? h1.getBoundingClientRect().bottom : -1,
        scrollY: window.scrollY,
      };
    });

    expect(deals.headerBottom).toBeGreaterThan(0);
    expect(deals.scrollY).toBeLessThan(24);
    // Full heading sits below the sticky header — not half-clipped under it.
    expect(deals.headingTop).toBeGreaterThanOrEqual(deals.headerBottom - 1);
    expect(deals.headingBottom).toBeGreaterThan(deals.headerBottom + 20);

    await page.goBack();
    await expect(page).toHaveURL(/\/(\?|$)/);
    await expect(homeHero).toBeVisible({ timeout: 15_000 });

    const home = await page.evaluate(() => {
      const hero = document.querySelector("h1");
      const month = [...document.querySelectorAll("h2, h3")].find((el) =>
        (el.textContent ?? "").includes("Best wind by month"),
      );
      return {
        scrollY: window.scrollY,
        heroTop: hero?.getBoundingClientRect().top ?? 9999,
        monthTop: month?.getBoundingClientRect().top ?? 9999,
      };
    });

    expect(home.scrollY).toBeLessThan(80);
    expect(home.heroTop).toBeLessThan(400);
    expect(home.heroTop).toBeLessThan(home.monthTop);
  });
}
