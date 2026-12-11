import { expect, test } from "@playwright/test";

test("riding-day coverage and value stay consistent through fare refresh and currency changes", async ({ page }) => {
  // Five full page loads (deals ×3, Check flight ×2, spot) take ~22s on an
  // idle machine — past the 30s default once CI workers share the dev server.
  test.setTimeout(120_000);
  await page.addInitScript(() => {
    localStorage.setItem("kite_user_profile", JSON.stringify({
      homeAirport: "YUL", weightKg: 75, preferences: { currency: "CAD" },
      gear: [], completedAt: "2026-01-01T00:00:00Z",
    }));
  });
  let returnDay = "";
  let releaseRefresh!: () => void;
  const refreshReleased = new Promise<void>((resolve) => { releaseRefresh = resolve; });
  const quote = (currency: string, refreshed = false) => ({
    amount: String(refreshed ? (currency === "USD" ? 600 : 840) : (currency === "USD" ? 250 : 350)),
    amountUsd: refreshed ? 600 : 250,
    currency,
    median90d: refreshed ? (currency === "USD" ? 714 : 1000) : (currency === "USD" ? 357 : 500),
    sampleCount: 12, discountPct: 0, isRoundTrip: true,
    priceCheckedAt: new Date().toISOString(),
    deepLinkUrl: "https://www.skyscanner.com/", flightOfferId: "fixture", lastTicketingDate: null,
  });
  await page.route("**/api/**", async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname === "/api/wind") {
      // 6 kiteable daylight hours (07–12) of 12 daylight hours (06–17) on
      // each night of the trip; return day is calm. Daylight ride % = 50%.
      const hourly = Array.from({ length: 14 * 24 }, (_, i) => {
        const date = new Date();
        date.setDate(date.getDate() + Math.floor(i / 24));
        const hour = i % 24;
        const riding = date.toISOString().slice(0, 10) !== returnDay && hour >= 7 && hour < 13;
        const isDay = hour >= 6 && hour < 18;
        return {
          time: `${date.toISOString().slice(0, 10)}T${String(hour).padStart(2, "0")}:00`,
          isDay, windSpeedKts: !isDay ? 25 : riding ? 17 : 5,
          gustSpeedKts: !isDay ? 26 : riding ? 18 : 6,
          windDirectionDeg: 270,
        };
      });
      return route.fulfill({ json: { forecasts: Object.fromEntries(
        (url.searchParams.get("spotIds") ?? "").split(",").map((id) => [id, hourly]),
      ) } });
    }
    if (url.pathname === "/api/flights/prices/batch") {
      const body = route.request().postDataJSON();
      return route.fulfill({ json: { prices: Object.fromEntries(body.routes.map((r: {
        origin: string; destination: string; depart: string; returnDate?: string; adults?: number;
      }) => [
        [r.origin, r.destination, r.depart, r.returnDate ?? "", r.adults ?? 1, ""].join(":"),
        quote(body.currency),
      ])) } });
    }
    if (url.pathname === "/api/flights/price") {
      const onCheckFlight = /\/flights(?:\?|$)/.test(page.url());
      if (!onCheckFlight) await refreshReleased;
      return route.fulfill({
        json: quote(url.searchParams.get("currency") ?? "CAD", !onCheckFlight),
      });
    }
    return route.fulfill({ json: { user: null, reviews: [], riders: [] } });
  });
  const depart = new Date(); depart.setDate(depart.getDate() + 1);
  const returning = new Date(); returning.setDate(returning.getDate() + 5);
  returnDay = returning.toISOString().slice(0, 10);
  try {
    const dealsUrl = `/deals?from=YUL&depart=${depart.toISOString().slice(0, 10)}&return=${returning.toISOString().slice(0, 10)}`;
    await page.goto(dealsUrl, { waitUntil: "domcontentloaded" });
    const card = () => page.locator("div.group").filter({ has: page.getByText("#01", { exact: true }) }).first();
    const first = card();
    // Wait for the live fixture fare before asserting Wind Value — the
    // distance-model estimate (~$450 USD) briefly shows 2.7★ before batch
    // prices under the wind-dominant multiplicative blend. Keep CAD-first.
    await expect(first.getByText("CAD $350").filter({ visible: true })).toBeVisible({
      timeout: 60_000,
    });
    await expect(first.getByText("50.0%", { exact: true })).toBeVisible();
    // 50% ride → 3★ wind × (0.6 + 0.4 × 4.75/5) at $250 USD → 2.94 → 2.9
    await expect(first.getByText("2.9", { exact: true })).toBeVisible();
    await expect(first.getByText("Typical CAD $500")).toHaveCount(0);
    await first.getByRole("link", { name: /Check flight/ }).click();
    await expect(page.getByText("Typical CAD $500")).toBeVisible();
    await expect(page.getByText("30% below typical")).toBeVisible();
    await page.goto(dealsUrl, { waitUntil: "domcontentloaded" });
    await expect(card()).toBeVisible({ timeout: 60_000 });
    releaseRefresh();
    await expect(card().getByText("CAD $840").filter({ visible: true })).toBeVisible({
      timeout: 60_000,
    });
    // Refreshed $600 USD → flightNorm 3/5 → 3 × 0.84 → 2.52 → 2.5
    await expect(card().getByText("2.5", { exact: true })).toBeVisible();

    await page.evaluate(() => {
      const profile = JSON.parse(localStorage.getItem("kite_user_profile")!);
      profile.preferences.currency = "USD";
      localStorage.setItem("kite_user_profile", JSON.stringify(profile));
      window.dispatchEvent(new Event("kite:profile-changed"));
    });
    // Currency code labels are gone; amounts keep a `$` symbol (batch may
    // return the initial USD fixture or the post-refresh quote).
    await expect(card().getByText(/Current price/)).toHaveCount(0);
    await expect(
      card().locator("[data-deal-zone='flight'] [data-deal-zone-metric]"),
    ).toHaveText(/\$[\d,]+/);
    await expect(
      card().locator("[data-deal-zone='flight'] [data-deal-zone-metric]"),
    ).not.toHaveText(/CAD/);
    await expect(card().getByText("2.5", { exact: true })).toBeVisible();
    await card().getByRole("link", { name: /Check flight/ }).click();
    await expect(page.getByText(/Typical (CAD )?\$[\d,]+/)).toBeVisible();
    await expect(page.getByText(/below typical/)).toBeVisible();
    await page.goto(dealsUrl, { waitUntil: "domcontentloaded" });
    const spotHref = await card().getByRole("link", { name: /Go to spot/ }).getAttribute("href");
    await page.goto(spotHref!, { waitUntil: "domcontentloaded" });
    // #148 renames live Riding Time heading to "daylight hours" (was "8-hour day").
    await expect(page.getByRole("heading", { name: "Riding Time · daylight hours" })).toBeVisible({
      timeout: 30_000,
    });
    // Assert on the Riding Time card's summary line so a mismatch prints
    // what the page actually says (getByText only reports "not found").
    const ridingSummary = page
      .getByRole("heading", { name: "Riding Time · daylight hours" })
      .locator("xpath=following-sibling::p[1]");
    await expect(ridingSummary).toHaveText(/50% of daylight hours · daylight only/);
  } finally {
    releaseRefresh();
  }
});
