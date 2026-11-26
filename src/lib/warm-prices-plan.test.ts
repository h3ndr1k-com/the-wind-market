import { describe, it, expect, vi } from "vitest";

// These cases cover the flex-on plan. Flex-off (the current default) is
// covered in warm-prices-plan.flex-off.test.ts.
vi.mock("@/lib/feature-flags", () => ({ FLEX_DATES_ENABLED: true }));
import {
  buildWarmPlan,
  buildOriginWarmPlan,
  homepageWarmTargets,
  popularRegionMonthWarmWindows,
  planKey,
} from "./warm-prices-plan";
import { dealsFirstPaintWindows } from "./warm-windows";
import { trendingEntries, trendingTripWindow, TRENDING_POOL_MAX } from "./trending-window";
import { ymdLocal } from "./utils";

// UTC noon — unambiguous instant so the UTC-based trending window is
// deterministic regardless of the test machine's timezone.
const TODAY = new Date("2026-07-16T12:00:00Z");
const ORIGINS = ["JFK", "DUB", "YUL"];
const PINNED = trendingTripWindow(TODAY);

function ymdPlus(days: number): string {
  const d = new Date(TODAY);
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() + days);
  return ymdLocal(d);
}

describe("buildWarmPlan (default mode — /deals worker-pool plan)", () => {
  const { plan, skippedHorizon } = buildWarmPlan(ORIGINS, TODAY, false);

  it("emits routes for every origin and no origin==destination pairs", () => {
    expect(plan.length).toBeGreaterThan(0);
    for (const origin of ORIGINS) {
      expect(plan.some((r) => r.origin === origin)).toBe(true);
    }
    expect(plan.every((r) => r.origin !== r.destination)).toBe(true);
  });

  it("dedupes and stays within the inventory horizon", () => {
    const keys = plan.map(planKey);
    expect(new Set(keys).size).toBe(keys.length);
    const horizon = TODAY.getTime() + 180 * 86_400_000;
    for (const r of plan) {
      expect(new Date(r.depart + "T12:00:00Z").getTime()).toBeLessThanOrEqual(
        horizon,
      );
    }
    expect(skippedHorizon).toBeGreaterThanOrEqual(0);
  });

  it("covers the /deals first-paint windows (warm-set ⊇ priced-set)", () => {
    const firstPaint = dealsFirstPaintWindows(30);
    const planKeys = new Set(
      plan.map((r) => `${r.origin}|${r.destination}|${r.depart}|${r.returnDate}`),
    );
    const horizon = TODAY.getTime() + 180 * 86_400_000;
    for (const origin of ORIGINS) {
      for (const w of firstPaint) {
        if (w.destination === origin) continue;
        if (new Date(w.depart + "T12:00:00Z").getTime() > horizon) continue;
        expect(
          planKeys.has(`${origin}|${w.destination}|${w.depart}|${w.returnDate}`),
        ).toBe(true);
      }
    }
  });

  it("covers ten Caribbean candidates for a seven-night January search", () => {
    const january = popularRegionMonthWarmWindows(TODAY).filter(
      (window) => window.depart.startsWith("2027-01-"),
    );
    // Caribbean is emitted first for each month; its ten warm targets must be
    // ten distinct commercial hubs, matching Deals' own hub dedupe.
    const caribbean = january.slice(0, 10);
    const caribbeanAirports = new Set(
      caribbean.map((window) => window.destination),
    );
    expect(caribbean).toHaveLength(10);
    expect(caribbeanAirports.size).toBe(10);
    const yulJanuary = plan.filter(
      (route) =>
        route.origin === "YUL" &&
        route.depart.startsWith("2027-01-") &&
        caribbeanAirports.has(route.destination),
    );
    expect(yulJanuary.length).toBeGreaterThanOrEqual(10);
    expect(
      plan
        .slice(0, ORIGINS.length * 10)
        .filter(
          (route) =>
            route.origin === "YUL" &&
            route.depart.startsWith("2027-01-") &&
            caribbeanAirports.has(route.destination),
        ),
    ).toHaveLength(10);
    for (const route of yulJanuary) {
      const tripDays =
        (new Date(`${route.returnDate}T12:00:00Z`).getTime() -
          new Date(`${route.depart}T12:00:00Z`).getTime()) /
        86_400_000;
      expect(tripDays).toBe(7);
    }
  });
});

describe("buildWarmPlan (expanded mode)", () => {
  it("plans the X window across the full destination pool", () => {
    const { plan } = buildWarmPlan(["JFK"], TODAY, true);
    expect(plan.length).toBeGreaterThan(100);
    for (const r of plan) {
      expect(r.depart).toBe(ymdPlus(30));
      expect(r.returnDate).toBe(ymdPlus(37));
    }
  });
});

describe("homepageWarmTargets (deal-engine → flight_prices)", () => {
  const targets = homepageWarmTargets(TODAY);

  it("warms the full snapshot pool's airports for the pinned window", () => {
    // The warmed airport set must equal the pool the Trending row prices —
    // the current-month snapshot entries' nearestAirport, deduped. The pool
    // (≤TRENDING_POOL_MAX) is wider than the 10 displayed so backfill cards
    // also cache-hit after the live 4.5★ floor culls calm spots.
    const expected = [
      ...new Set(
        trendingEntries(TODAY).map((e) => e.nearestAirport.toUpperCase().trim()),
      ),
    ];
    expect(targets.airports).toEqual(expected);
    expect(targets.airports.length).toBeGreaterThan(0);
    expect(targets.airports.length).toBeLessThanOrEqual(TRENDING_POOL_MAX);
    expect(targets.depart).toBe(PINNED.depart);
    expect(targets.returnDate).toBe(PINNED.returnDate);
  });
});

describe("trendingTripWindow", () => {
  it("is stable across a UTC week and only advances on the week boundary", () => {
    const monday = new Date("2026-07-13T12:00:00Z");
    const sunday = new Date("2026-07-19T23:00:00Z");
    const nextMonday = new Date("2026-07-20T01:00:00Z");
    const w = trendingTripWindow(monday);
    expect(trendingTripWindow(sunday)).toEqual(w);
    expect(trendingTripWindow(nextMonday)).not.toEqual(w);
  });

  it("pins depart ≥31 days out and a 7-day trip", () => {
    const w = trendingTripWindow(TODAY);
    const departMs = new Date(w.depart + "T12:00:00Z").getTime();
    const daysOut = (departMs - TODAY.getTime()) / 86_400_000;
    expect(daysOut).toBeGreaterThanOrEqual(31);
    const retMs = new Date(w.returnDate + "T12:00:00Z").getTime();
    expect((retMs - departMs) / 86_400_000).toBe(7);
  });
});

describe("buildOriginWarmPlan (/deals cold-origin fallback)", () => {
  const routes = buildOriginWarmPlan("DUB", TODAY, 12);

  it("excludes the origin and dedupes (destination, window) pairs", () => {
    expect(routes.every((r) => r.destination !== "DUB")).toBe(true);
    const keys = routes.map((r) => `${r.destination}|${r.depart}|${r.returnDate}`);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it("warms the deals first-paint windows", () => {
    const dealsKeys = new Set(
      routes.map((r) => `${r.destination}|${r.depart}|${r.returnDate}`),
    );
    for (const w of dealsFirstPaintWindows(12)) {
      if (w.destination === "DUB") continue;
      expect(dealsKeys.has(`${w.destination}|${w.depart}|${w.returnDate}`)).toBe(
        true,
      );
    }
  });
});
