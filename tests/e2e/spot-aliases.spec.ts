import { expect, test } from "@playwright/test";

const REDIRECTS: Array<[string, string]> = [
  ["/spots/punta-tiburon-columbia", "/spots/punta-tiburon-colombia"],
  ["/spots/nordemey", "/spots/norderney"],
  ["/spots/cabarete-kite-beach", "/spots/cabarete"],
  ["/spots/la-ventana-baja", "/spots/la-ventana"],
  ["/spots/langebaan-sa", "/spots/langebaan"],
  ["/spots/dakhla-morocco", "/spots/dakhla-lagoon-morocco"],
  ["/spots/ala%C3%A7ati-turkey", "/spots/alacati"],
];

for (const [from, to] of REDIRECTS) {
  test(`${from} answers a permanent redirect to ${to}`, async ({ request }) => {
    const res = await request.get(from, { maxRedirects: 0 });
    // Next answers permanent redirects with 308; search engines treat it like 301.
    expect([301, 308]).toContain(res.status());
    expect(new URL(res.headers()["location"], "http://x").pathname).toBe(to);
  });
}

test("an old slug lands on the merged spot page", async ({ page }) => {
  await page.goto("/spots/la-ventana-baja", { waitUntil: "domcontentloaded" });
  await expect(page).toHaveURL(/\/spots\/la-ventana$/);
  await expect(page.getByRole("heading", { level: 1 })).toContainText("La Ventana");
});

test("the sitemap lists kept slugs only", async ({ request }) => {
  const xml = await (await request.get("/sitemap.xml")).text();
  expect(xml).toContain("/spots/cabarete<");
  for (const dropped of ["cabarete-kite-beach", "la-ventana-baja", "nordemey", "punta-tiburon-columbia"]) {
    expect(xml).not.toContain(`/spots/${dropped}<`);
  }
});
