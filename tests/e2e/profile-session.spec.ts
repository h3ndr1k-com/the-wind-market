import { expect, test, type Page, type Request } from "@playwright/test";

// Exercises the signed-in useProfile path, which only runs when the browser
// Supabase client is configured. CI boots with no env, so this is opt-in:
//   NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:54321 \
//   NEXT_PUBLIC_SUPABASE_ANON_KEY=placeholder BYPASS_AUTH=true npm run dev
//   E2E_FAKE_SUPABASE=1 npx playwright test tests/e2e/profile-session.spec.ts
// All auth/profile API calls are mocked in the browser; nothing reaches a
// real Supabase project.
test.skip(
  !process.env.E2E_FAKE_SUPABASE,
  "needs a dev server started with placeholder Supabase env (see header)",
);

type Row = Record<string, unknown>;

function rowFor(userId: string, email: string, patch: Row = {}): Row {
  return {
    user_id: userId,
    email,
    display_name: null,
    home_airport: null,
    completed_at: null,
    gear: [],
    favorite_spots: [],
    ...patch,
  };
}

async function mockAccount(
  page: Page,
  account: { id: string; email: string; row: Row | null } | null,
) {
  const state = { row: account?.row ?? null, saves: [] as Row[] };
  await page.route("**/api/auth/me", (route) =>
    route.fulfill({
      json: account
        ? {
            user: { id: account.id, email: account.email },
            access_token: "placeholder-access",
            refresh_token: "placeholder-refresh",
          }
        : { user: null, access_token: null, refresh_token: null },
    }),
  );
  await page.route("**/api/profile/load", (route) =>
    account
      ? route.fulfill({ json: { profile: state.row } })
      : route.fulfill({ status: 401, json: { error: "unauthorized" } }),
  );
  await page.route("**/api/profile/save", async (route) => {
    if (!account) return route.fulfill({ status: 401, json: {} });
    const body = route.request().postDataJSON() as Row;
    state.saves.push(body);
    state.row = { ...(state.row ?? {}), ...body, user_id: account.id };
    await route.fulfill({ json: { profile: state.row } });
  });
  return state;
}

const banner = (page: Page) =>
  page.getByRole("status").filter({ hasText: /your profile/i });

async function waitForProfileLoad(page: Page, trigger: () => Promise<unknown>) {
  const loaded = page.waitForResponse("**/api/profile/load");
  await trigger();
  await loaded;
  await page.waitForTimeout(1_000);
}

test("signed-in user with a name but no completedAt is not nagged", async ({ page }) => {
  await mockAccount(page, {
    id: "user-named",
    email: "named@example.com",
    row: rowFor("user-named", "named@example.com", { display_name: "Hendrik", home_airport: "YUL" }),
  });
  await waitForProfileLoad(page, () => page.goto("/spots", { waitUntil: "domcontentloaded" }));
  await expect(banner(page)).toHaveCount(0);
});

const navButton = (page: Page) =>
  page.getByRole("navigation").getByRole("link", { name: "Complete profile" });

test("a signed-in account with no name or completedAt is never asked to complete a profile", async ({ page }) => {
  await mockAccount(page, {
    id: "user-new",
    email: "new@example.com",
    row: rowFor("user-new", "new@example.com"),
  });
  // Past the welcome visits too, so neither the bar nor the nav button may show.
  await page.addInitScript(() => localStorage.setItem("kite_profile_welcome_visits", "5"));
  await waitForProfileLoad(page, () => page.goto("/spots", { waitUntil: "domcontentloaded" }));
  await expect(banner(page)).toHaveCount(0);
  await expect(navButton(page)).toHaveCount(0);
  await expect(page.locator("html")).not.toHaveAttribute("data-profile-banner", "true");

  await waitForProfileLoad(page, () => page.goto("/deals?from=YUL", { waitUntil: "domcontentloaded" }));
  await expect(banner(page)).toHaveCount(0);
  await expect(navButton(page)).toHaveCount(0);
});

test("saving /profile stamps completed_at and it persists", async ({ page }) => {
  const state = await mockAccount(page, {
    id: "user-save",
    email: "save@example.com",
    row: rowFor("user-save", "save@example.com"),
  });
  await waitForProfileLoad(page, () => page.goto("/profile", { waitUntil: "domcontentloaded" }));
  // Accessible name includes the icon ligature ("save Save").
  const save = page.getByRole("button", { name: /\bSave$/ });
  await expect(save).toBeVisible({ timeout: 30_000 });

  const saved = page.waitForRequest(
    (req: Request) => req.url().includes("/api/profile/save") && req.method() === "POST",
  );
  await save.click();
  const body = (await saved).postDataJSON() as Row;
  expect(typeof body.completed_at).toBe("string");

  await waitForProfileLoad(page, () => page.reload({ waitUntil: "domcontentloaded" }));
  expect(state.row?.completed_at).toBe(body.completed_at);
});

test("signing out drops the previous account's cached profile", async ({ page, context }) => {
  await mockAccount(page, {
    id: "user-a",
    email: "a@example.com",
    row: rowFor("user-a", "a@example.com", {
      display_name: "Rider A",
      home_airport: "YUL",
      completed_at: "2026-01-01T00:00:00.000Z",
    }),
  });
  await waitForProfileLoad(page, () => page.goto("/spots", { waitUntil: "domcontentloaded" }));
  expect(await page.evaluate(() => localStorage.getItem("kite_user_profile"))).toContain("Rider A");

  await page.unrouteAll({ behavior: "ignoreErrors" });
  await context.clearCookies();
  await mockAccount(page, null);
  const me = page.waitForResponse("**/api/auth/me");
  await page.goto("/spots", { waitUntil: "domcontentloaded" });
  await me;

  await expect(banner(page)).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem("kite_user_profile"))).toBeNull();
});

test("a different account never inherits the previous account's cache", async ({ page }) => {
  await page.addInitScript(() => {
    if (sessionStorage.getItem("seeded")) return;
    sessionStorage.setItem("seeded", "1");
    localStorage.setItem(
      "kite_user_profile",
      JSON.stringify({
        name: "Rider A",
        homeAirport: "YUL",
        email: "a@example.com",
        phone: "+1 555 0100",
        completedAt: "2026-01-01T00:00:00.000Z",
      }),
    );
    localStorage.setItem("kite_user_profile:owner", "user-a");
  });
  await mockAccount(page, { id: "user-b", email: "b@example.com", row: null });

  const firstSave = page.waitForRequest(
    (req: Request) => req.url().includes("/api/profile/save") && req.method() === "POST",
  );
  await page.goto("/spots", { waitUntil: "domcontentloaded" });
  const body = (await firstSave).postDataJSON() as Row;

  expect(body.email).toBe("b@example.com");
  expect(body.display_name ?? null).not.toBe("Rider A");
  expect(body.home_airport ?? null).not.toBe("YUL");
  expect(body.phone ?? null).not.toBe("+1 555 0100");
  expect(body.completed_at ?? null).toBeNull();
  // Signed in, so never asked to complete a profile.
  await expect(banner(page)).toHaveCount(0);
  expect(await page.evaluate(() => localStorage.getItem("kite_user_profile:owner"))).toBe("user-b");
});
