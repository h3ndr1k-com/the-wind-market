import { expect, test } from "@playwright/test";

test("riding-day coverage and value stay consistent through fare refresh and currency changes", async ({ page }) => {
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
      await refreshReleased;
      return route.fulfill({ json: quote(url.searchParams.get("currency") ?? "CAD", true) });
    }
    return route.fulfill({ json: { user: null, reviews: [], riders: [] } });
  });
  const depart = new Date(); depart.setDate(depart.getDate() + 1);
  const returning = new Date(); returning.setDate(returning.getDate() + 5);
  returnDay = returning.toISOString().slice(0, 10);
  try {
    await page.goto(`/deals?from=YUL&depart=${depart.toISOString().slice(0, 10)}&return=${returning.toISOString().slice(0, 10)}`, { waitUntil: "domcontentloaded" });
    const first = page.locator("div.group").filter({ has: page.getByText("#01", { exact: true }) }).first();
<<<<<<< HEAD
    // Live ride % = kiteable daylight hours / total daylight hours (#149),
    // not the old capped 8h riding-day scale. Fixture: 6 windy of 12
    // daylight hours per day → 50%. Stars blend wind + absolute fare.
    await expect(first.getByText("50.0%", { exact: true })).toBeVisible();
    await expect(first.getByText("3.7", { exact: true })).toBeVisible();
    // Ambiguous-$ currencies use "CAD $N" (not Intl's "CA$N").
=======
    // Wait for the live fixture fare before asserting Wind Value — the
    // distance-model estimate (~$450) briefly shows 3.3★ before batch prices.
>>>>>>> origin/cursor/fix-main-e2e-ride-day-1b3b
    await expect(first.getByText("CAD $350").filter({ visible: true })).toBeVisible();
    await expect(first.getByText("50.0%", { exact: true })).toBeVisible();
    await expect(first.getByText("3.7", { exact: true })).toBeVisible();
    // Ambiguous-$ currencies use "CAD $N" (not Intl's "CA$N").
    await expect(first.getByText("Typical CAD $500")).toBeVisible();
    await expect(first.getByText("30% below typical")).toBeVisible();
    releaseRefresh();
<<<<<<< HEAD
    await expect(first.getByText("3.0", { exact: true })).toBeVisible();
=======
>>>>>>> origin/cursor/fix-main-e2e-ride-day-1b3b
    await expect(first.getByText("CAD $840").filter({ visible: true })).toBeVisible();
    await expect(first.getByText("3.0", { exact: true })).toBeVisible();
    await expect(first.getByText("Typical CAD $1,000")).toBeVisible();
    await expect(first.getByText("16% below typical")).toBeVisible();

    await page.evaluate(() => {
      const profile = JSON.parse(localStorage.getItem("kite_user_profile")!);
      profile.preferences.currency = "USD";
      localStorage.setItem("kite_user_profile", JSON.stringify(profile));
      window.dispatchEvent(new Event("kite:profile-changed"));
    });
    // Currency code labels are gone; amounts keep a `$` symbol (batch may
    // return the initial USD fixture or the post-refresh quote).
    await expect(first.getByText(/Current price/)).toHaveCount(0);
    await expect(first.getByText(/^\$[\d,]+$/).filter({ visible: true }).first()).toBeVisible();
    await expect(first.getByText(/^Typical \$[\d,]+$/)).toBeVisible();
    await expect(first.getByText("3.0", { exact: true })).toBeVisible();
    const spotHref = await first.getByRole("link", { name: /Go to spot/ }).getAttribute("href");
    await page.goto(spotHref!, { waitUntil: "domcontentloaded" });
<<<<<<< HEAD
    await expect(page.getByRole("heading", { name: "Riding Time · daylight hours" })).toBeVisible();
    await expect(page.getByText(/of daylight hours.*daylight only/)).toBeVisible();
    await expect(page.locator("strong", { hasText: "50%" })).toBeVisible();
=======
    await expect(page.getByRole("heading", { name: "Riding Time · 8-hour day" })).toBeVisible();
    await expect(page.getByText(/50% of daylight hours.*daylight only/)).toBeVisible();
>>>>>>> origin/cursor/fix-main-e2e-ride-day-1b3b
  } finally {
    releaseRefresh();
  }
});
