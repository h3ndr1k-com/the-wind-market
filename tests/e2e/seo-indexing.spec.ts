import { expect, test, type Page } from "@playwright/test";

// Parameter variants of indexable pages point to the clean URL; filter and
// sign-in pages are noindex,follow; nothing indexable is blocked in robots.txt.

async function head(page: Page, path: string) {
  const res = await page.request.get(path);
  expect(res.status()).toBe(200);
  const html = await res.text();
  const canonical = html.match(/<link rel="canonical" href="([^"]+)"/)?.[1] ?? null;
  const robots = html.match(/<meta name="robots" content="([^"]+)"/)?.[1] ?? null;
  return { canonical, robots };
}

test.describe("indexing tags", () => {
  test("spot page parameter variants canonicalise to the clean URL", async ({ page }) => {
    for (const path of [
      "/spots/jeffreys-bay?month=9",
      "/spots/jeffreys-bay?depart=2027-01-02&return=2027-01-09&wind_value=5.0",
    ]) {
      const { canonical, robots } = await head(page, path);
      expect(canonical, path).toMatch(/\/spots\/jeffreys-bay$/);
      expect(robots, path).toBe("index, follow");
    }
  });

  test("plain /spots is indexable with its own canonical and the real count", async ({ page }) => {
    const res = await page.request.get("/spots");
    expect(await res.text()).not.toContain("450+");
    const { canonical, robots } = await head(page, "/spots");
    expect(canonical).toMatch(/\/spots$/);
    expect(robots).toBe("index, follow");
  });

  test("filtered /spots lists are noindex,follow with no canonical", async ({ page }) => {
    for (const path of ["/spots?country=Chile&month=10", "/spots?month=0", "/spots?q=tarifa"]) {
      const { canonical, robots } = await head(page, path);
      expect(robots, path).toBe("noindex, follow");
      expect(canonical, path).toBeNull();
    }
  });

  test("robots.txt doesn't block noindexed pages or /spots", async ({ page }) => {
    const txt = await (await page.request.get("/robots.txt")).text();
    for (const path of ["login", "wind", "flights"]) {
      expect(txt).not.toMatch(new RegExp(`^Disallow: /${path}$`, "m"));
    }
    expect(txt).not.toMatch(/^Disallow: \/spots/m);
  });

  // /login answers 503 when Supabase env is missing; run with placeholder
  // env as described in login-loading.spec.ts.
  test("/login is noindex,follow", async ({ page }) => {
    test.skip(!process.env.E2E_FAKE_SUPABASE, "needs placeholder Supabase env (see login-loading.spec.ts)");
    expect((await head(page, "/login")).robots).toBe("noindex, follow");
  });

  test("sitemap lists only clean URLs", async ({ page }) => {
    const xml = await (await page.request.get("/sitemap.xml")).text();
    const locs = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
    expect(locs.length).toBeGreaterThan(100);
    expect(locs.filter((l) => l.includes("?") || l.includes("&amp;"))).toEqual([]);
  });
});
