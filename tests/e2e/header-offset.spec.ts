import { expect, test } from "@playwright/test";

const completedProfile = {
  name: "Offset Rider",
  homeAirport: "YUL",
  email: "offset@example.com",
  completedAt: "2026-01-01T00:00:00.000Z",
};

function tripQuery() {
  const depart = new Date();
  depart.setUTCDate(depart.getUTCDate() + 45);
  const ret = new Date(depart);
  ret.setUTCDate(ret.getUTCDate() + 7);
  return `from=YUL&date_mode=fixed&depart=${depart.toISOString().slice(0, 10)}&return=${ret.toISOString().slice(0, 10)}`;
}

for (const withBanner of [false, true]) {
  test(`scrolled-to deal card lands just below the fixed header (${withBanner ? "with" : "without"} profile banner)`, async ({
    page,
  }) => {
    test.setTimeout(150_000);
    await page.addInitScript(
      ({ profile, withBanner }) => {
        if (withBanner) localStorage.removeItem("kite_user_profile");
        else localStorage.setItem("kite_user_profile", JSON.stringify(profile));
      },
      { profile: completedProfile, withBanner },
    );

    await page.goto(`/deals?${tripQuery()}`, { waitUntil: "domcontentloaded" });
    const card = page.locator('[data-deal-rank="5"]');
    await expect(card).toBeVisible({ timeout: 90_000 });
    const html = page.locator("html");
    if (withBanner) {
      await expect(html).toHaveAttribute("data-profile-banner", "true");
    } else {
      await expect(html).not.toHaveAttribute("data-profile-banner", "true");
    }

    const headerBottom = await page.locator("nav.fixed").first().evaluate((nav) =>
      nav.getBoundingClientRect().bottom,
    );
    expect(headerBottom).toBeGreaterThan(0);

    // html { scroll-behavior: smooth } makes behavior:"auto" animate, and
    // "instant" is ignored on some Chromium builds. Force auto, re-scroll
    // until scroll-margin has parked the card under the sticky header.
    await expect
      .poll(
        async () => {
          return card.evaluate((el) => {
            const html = document.documentElement;
            const previous = html.style.scrollBehavior;
            html.style.scrollBehavior = "auto";
            el.scrollIntoView({ block: "start", behavior: "instant" });
            el.scrollIntoView({ block: "start", behavior: "auto" });
            const nav = document.querySelector("nav.fixed");
            const header = nav ? nav.getBoundingClientRect().bottom : 0;
            const top = el.getBoundingClientRect().top;
            html.style.scrollBehavior = previous;
            return Math.abs(top - header);
          });
        },
        { timeout: 5_000 },
      )
      .toBeLessThanOrEqual(2);
  });
}
