import { expect, test, type Page } from "@playwright/test";

const WIDTHS = [375, 390, 430, 768, 820, 1024, 1440] as const;
const ALIGN_TOL_PX = 2;

test.describe("home trending card alignment", () => {
  test("trending cards share size, stars and CTAs without overflow", async ({
    page,
  }, testInfo) => {
    test.skip(
      testInfo.project.name !== "desktop-chromium",
      "viewport loop covers mobile and tablet on one project",
    );
    await page.goto("/", { waitUntil: "domcontentloaded" });
    await expect(page.locator("[data-trending-card]").first()).toBeVisible({
      timeout: 30_000,
    });

    for (const width of WIDTHS) {
      await page.setViewportSize({
        width,
        height: width < 500 ? 844 : width < 900 ? 1180 : 900,
      });
      await expect(page.locator("[data-trending-card]").first()).toBeVisible();
      await assertTrendingAlign(page, width);
    }
  });

  test("CTAs stay bottom-aligned when cards carry extra sibling lines", async ({
    page,
  }, testInfo) => {
    test.skip(
      testInfo.project.name !== "desktop-chromium",
      "viewport loop covers mobile and tablet on one project",
    );
    // Inject only after hydration: lines added to SSR HTML before React
    // hydrates cause a mismatch and get thrown away with the regenerated tree.
    await page.goto("/", { waitUntil: "networkidle" });
    await expect(page.locator("[data-trending-card]").first()).toBeVisible({
      timeout: 30_000,
    });

    for (const width of [390, 768, 1280, 1920] as const) {
      await page.setViewportSize({
        width,
        height: width < 500 ? 844 : width < 900 ? 1180 : 900,
      });
      // Live data decides which cards have "+ N more spots" / "+ Name"
      // lines, so give cards 0, 1 and 2 extra lines to pin the layout.
      // The live /api/trending result can replace the server snapshot after
      // the page goes idle; React then recreates the cards and drops the
      // injected lines. Inject, measure and count as one retried step so a
      // late swap re-runs it instead of failing the count.
      await expect(async () => {
        await page.evaluate(() => {
          const cards = Array.from(
            document.querySelectorAll("[data-trending-card]"),
          );
          cards.forEach((card, i) => {
            card.querySelectorAll("[data-e2e-extra-line]").forEach((n) => n.remove());
            const body = card.querySelector("[data-trending-body]");
            for (let k = 0; k < i % 3; k++) {
              const line = document.createElement("div");
              line.className = "trending-meta text-primary font-medium";
              line.dataset.e2eExtraLine = "";
              line.textContent = k === 0 ? "+ 5 more spots" : "+ Takapuna";
              body?.appendChild(line);
            }
          });
        });
        const cardCount = await page.locator("[data-trending-card]").count();
        const expectedExtra = Array.from({ length: cardCount }, (_, i) => i % 3)
          .reduce((a, b) => a + b, 0);
        await assertTrendingAlign(page, width);
        // Guard against the injected lines being dropped (test would pass vacuously).
        await expect(page.locator("[data-e2e-extra-line]")).toHaveCount(
          expectedExtra,
          { timeout: 1_000 },
        );
      }).toPass({ timeout: 30_000 });

      const ctaRows = await page
        .locator("[data-trending-card]")
        .evaluateAll((els) =>
          els.map((el) => {
            const box = el.getBoundingClientRect();
            const spot = el
              .querySelector("[data-trending-cta='spot']")!
              .getBoundingClientRect();
            const flights = el
              .querySelector("[data-trending-cta='flights']")!
              .getBoundingClientRect();
            return {
              spotOffset: spot.top - box.top,
              bottomGap: box.bottom - flights.bottom,
            };
          }),
        );
      const first = ctaRows[0];
      ctaRows.forEach((row, i) => {
        expect(
          Math.abs(row.spotOffset - first.spotOffset),
          `cta offset ${width} #${i}`,
        ).toBeLessThanOrEqual(ALIGN_TOL_PX);
        expect(row.bottomGap, `cta clipped ${width} #${i}`).toBeGreaterThan(0);
        expect(
          Math.abs(row.bottomGap - first.bottomGap),
          `cta bottom gap ${width} #${i}`,
        ).toBeLessThanOrEqual(ALIGN_TOL_PX);
      });
    }
  });
});

async function assertTrendingAlign(page: Page, width: number) {
  const cards = page.locator("[data-trending-card]");
  const count = await cards.count();
  expect(count, `expected trending cards at ${width}px`).toBeGreaterThanOrEqual(2);

  const geometry = await cards.evaluateAll((els) =>
    els.map((el) => {
      const box = el.getBoundingClientRect();
      const stars = el
        .querySelector("[data-trending-stars-row]")
        ?.getBoundingClientRect();
      const spot = el
        .querySelector("[data-trending-cta='spot']")
        ?.getBoundingClientRect();
      const flights = el
        .querySelector("[data-trending-cta='flights']")
        ?.getBoundingClientRect();
      return {
        width: box.width,
        height: box.height,
        starsHeight: stars?.height ?? NaN,
        starsTop: stars?.top ?? NaN,
        spotHeight: spot?.height ?? NaN,
        flightsHeight: flights?.height ?? NaN,
        spotBottom: spot?.bottom ?? NaN,
        flightsTop: flights?.top ?? NaN,
      };
    }),
  );

  const within = (x: number, y: number) => Math.abs(x - y) <= ALIGN_TOL_PX;
  const first = geometry[0];
  for (let i = 1; i < geometry.length; i++) {
    const g = geometry[i];
    expect(within(g.width, first.width), `card width ${width} #${i}`).toBe(true);
    expect(within(g.height, first.height), `card height ${width} #${i}`).toBe(
      true,
    );
    expect(within(g.starsHeight, first.starsHeight), `stars ${width} #${i}`).toBe(
      true,
    );
    expect(within(g.spotHeight, first.spotHeight), `spot cta ${width} #${i}`).toBe(
      true,
    );
    expect(
      within(g.flightsHeight, first.flightsHeight),
      `flights cta ${width} #${i}`,
    ).toBe(true);
    expect(within(g.spotHeight, g.flightsHeight), `cta pair ${width} #${i}`).toBe(
      true,
    );
    expect(g.flightsTop).toBeGreaterThan(g.spotBottom - ALIGN_TOL_PX);
  }

  const overflows = await cards.evaluateAll((els) => {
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
        if (node.tagName === "IMG") continue;
        // Icon-font ligatures ("star_half", "flight") are wider than the
        // 1em glyph box; overflow:hidden clips the ligature, not the UI.
        if (node.classList.contains("material-symbols-outlined")) continue;
        // Long country names truncate with ellipsis — scrollWidth stays full
        // while clientWidth is the clipped box. That is intentional, not a leak.
        if (getComputedStyle(node).textOverflow === "ellipsis") continue;
        if (node.scrollWidth > node.clientWidth + 1) {
          bad.push(
            `${node.tagName.toLowerCase()}.${String(node.className).slice(0, 48)} sw=${node.scrollWidth} cw=${node.clientWidth} [${(node.textContent ?? "").trim().slice(0, 32)}]`,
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
