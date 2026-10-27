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

    const { headerBottom, cardTop } = await card.evaluate(async (el) => {
      el.scrollIntoView({ block: "start", behavior: "instant" });
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      const nav = document.querySelector("nav.fixed");
      return {
        headerBottom: nav ? nav.getBoundingClientRect().bottom : 0,
        cardTop: el.getBoundingClientRect().top,
      };
    });

    expect(headerBottom).toBeGreaterThan(0);
    // Not hidden under the nav, and not pushed down by a doubled offset.
    expect(cardTop).toBeGreaterThanOrEqual(headerBottom - 1);
    expect(cardTop).toBeLessThanOrEqual(headerBottom + 2);
  });
}
