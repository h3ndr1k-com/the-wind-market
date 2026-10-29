import { expect, test, type Page } from "@playwright/test";

const WIDTHS = [375, 390, 430, 768, 820, 1024, 1440] as const;
const ALIGN_TOL_PX = 2;

test.describe("deal card zone alignment", () => {
  test("three inner boxes align and do not overflow at mobile and tablet", async ({
    page,
  }, testInfo) => {
    test.skip(
      testInfo.project.name !== "desktop-chromium",
      "viewport loop covers mobile and tablet on one project",
    );
    await stubDealsApis(page);
    const { depart, returning } = futureTrip();
    await page.goto(
      `/deals?from=YUL&date_mode=fixed&depart=${depart}&return=${returning}`,
      { waitUntil: "domcontentloaded" },
    );
    await expect(page.locator("[data-deal-zones]").first()).toBeVisible({
      timeout: 30_000,
    });

    for (const width of WIDTHS) {
      await page.setViewportSize({
        width,
        height: width < 500 ? 844 : 1180,
      });
      await expect(page.locator("[data-deal-zones]").first()).toBeVisible();
      await assertZonesAlign(page, width);
    }
  });
});

function futureTrip() {
  const departDate = new Date();
  departDate.setUTCDate(departDate.getUTCDate() + 45);
  const returnDate = new Date(departDate);
  returnDate.setUTCDate(returnDate.getUTCDate() + 7);
  return {
    depart: departDate.toISOString().slice(0, 10),
    returning: returnDate.toISOString().slice(0, 10),
  };
}

async function stubDealsApis(page: Page) {
  await page.route("**/api/**", async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname === "/api/flights/prices/batch") {
      const body = route.request().postDataJSON() as {
        routes: Array<{
          origin: string;
          destination: string;
          depart: string;
          returnDate?: string;
          adults?: number;
        }>;
        currency: string;
        maxStops?: number;
      };
      const stopsSuffix =
        body.maxStops === 0
          ? ":NS"
          : body.maxStops === 1 || body.maxStops === 2
            ? `:CAP${body.maxStops}`
            : "";
      const prices = Object.fromEntries(
        body.routes.map((pricedRoute, index) => {
          const key =
            [
              pricedRoute.origin.toUpperCase(),
              pricedRoute.destination.toUpperCase(),
              pricedRoute.depart,
              pricedRoute.returnDate ?? "",
              pricedRoute.adults ?? 1,
              "",
            ].join(":") + stopsSuffix;
          return [
            key,
            {
              amount: String(450 + index * 10),
              amountUsd: 450 + index * 10,
              currency: body.currency,
              isRoundTrip: true,
              deepLinkUrl: "https://www.skyscanner.com/",
              flightOfferId: `test-${index}`,
              lastTicketingDate: null,
            },
          ];
        }),
      );
      return route.fulfill({ json: { prices, source: "l2" } });
    }
    return route.fulfill({ json: { user: null, reviews: [], riders: [] } });
  });
}

async function assertZonesAlign(page: Page, width: number) {
  const card = page.locator("[data-deal-rank='1']");
  await expect(card).toBeVisible();
  const zones = card.locator("[data-deal-zone]");
  await expect(zones).toHaveCount(3);

  const geometry = await zones.evaluateAll((els) =>
    els.map((el) => {
      const box = el.getBoundingClientRect();
      const heading = el
        .querySelector("[data-deal-zone-heading]")
        ?.getBoundingClientRect();
      const icons = el
        .querySelector("[data-deal-zone-icons]")
        ?.getBoundingClientRect();
      const metric = el
        .querySelector("[data-deal-zone-metric]")
        ?.getBoundingClientRect();
      const cta = el
        .querySelector("[data-deal-zone-cta]")
        ?.getBoundingClientRect();
      return {
        top: box.top,
        bottom: box.bottom,
        height: box.height,
        left: box.left,
        headingTop: heading?.top ?? NaN,
        iconsTop: icons?.top ?? NaN,
        iconsHeight: icons?.height ?? NaN,
        metricTop: metric?.top ?? NaN,
        ctaTop: cta?.top ?? NaN,
        ctaBottom: cta?.bottom ?? NaN,
        ctaHeight: cta?.height ?? NaN,
      };
    }),
  );

  expect(geometry, `expected 3 zones at ${width}px`).toHaveLength(3);
  const [a, b, c] = geometry;
  const within = (x: number, y: number) =>
    Math.abs(x - y) <= ALIGN_TOL_PX;

  expect(within(a.height, b.height), `zone heights ${width}`).toBe(true);
  expect(within(a.height, c.height), `zone heights ${width}`).toBe(true);
  expect(within(a.top, b.top), `zone tops ${width}`).toBe(true);
  expect(within(a.top, c.top), `zone tops ${width}`).toBe(true);
  expect(within(a.bottom, b.bottom), `zone bottoms ${width}`).toBe(true);
  expect(within(a.bottom, c.bottom), `zone bottoms ${width}`).toBe(true);

  expect(within(a.headingTop, b.headingTop), `heading baseline ${width}`).toBe(
    true,
  );
  expect(within(a.headingTop, c.headingTop), `heading baseline ${width}`).toBe(
    true,
  );
  expect(within(a.iconsTop, b.iconsTop), `icon row ${width}`).toBe(true);
  expect(within(a.iconsTop, c.iconsTop), `icon row ${width}`).toBe(true);
  expect(within(a.metricTop, b.metricTop), `metric baseline ${width}`).toBe(
    true,
  );
  expect(within(a.metricTop, c.metricTop), `metric baseline ${width}`).toBe(
    true,
  );

  expect(within(a.ctaHeight, b.ctaHeight), `cta height ${width}`).toBe(true);
  expect(within(a.ctaHeight, c.ctaHeight), `cta height ${width}`).toBe(true);
  expect(within(a.ctaBottom, b.ctaBottom), `cta bottom ${width}`).toBe(true);
  expect(within(a.ctaBottom, c.ctaBottom), `cta bottom ${width}`).toBe(true);
  expect(within(a.ctaTop, b.ctaTop), `cta top ${width}`).toBe(true);

  // Side by side, not stacked.
  expect(b.left).toBeGreaterThan(a.left + 8);
  expect(c.left).toBeGreaterThan(b.left + 8);

  const overflows = await zones.evaluateAll((els) => {
    const hidden = (node: Element) => {
      const style = getComputedStyle(node);
      if (style.display === "none" || style.visibility === "hidden") return true;
      if (node.clientWidth <= 1 && node.clientHeight <= 1) return true;
      return false;
    };
    const bad: string[] = [];
    for (const root of els) {
      const nodes = [root, ...Array.from(root.querySelectorAll("*"))];
      for (const node of nodes) {
        if (!(node instanceof HTMLElement)) continue;
        if (hidden(node)) continue;
        if (node.classList.contains("material-symbols-outlined")) continue;
        if (node.scrollWidth > node.clientWidth + 1) {
          bad.push(
            `${root.getAttribute("data-deal-zone")} ${node.tagName.toLowerCase()}.${String(node.className).slice(0, 48)} sw=${node.scrollWidth} cw=${node.clientWidth} [${(node.textContent ?? "").trim().slice(0, 32)}]`,
          );
        }
      }
    }
    return bad;
  });
  expect(overflows, `overflow at ${width}px:\n${overflows.join("\n")}`).toEqual(
    [],
  );
}
