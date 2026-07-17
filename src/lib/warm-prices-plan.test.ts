import { describe, it, expect } from "vitest";
import {
  buildWarmPlan,
  buildOriginWarmPlan,
  planKey,
} from "./warm-prices-plan";
import { dealsFirstPaintWindows } from "./warm-windows";
import { ymdLocal } from "./utils";

const TODAY = new Date("2026-07-16T12:00:00");
const ORIGINS = ["JFK", "DUB"];

function ymdPlus(days: number): string {
  const d = new Date(TODAY);
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() + days);
  return ymdLocal(d);
}

describe("buildWarmPlan (default mode)", () => {
  const { plan, skippedHorizon } = buildWarmPlan(ORIGINS, TODAY, false);

  it("emits routes for every origin and no origin==destination pairs", () => {
    expect(plan.length).toBeGreaterThan(0);
    for (const origin of ORIGINS) {
      expect(plan.some((r) => r.origin === origin)).toBe(true);
    }
    expect(plan.every((r) => r.origin !== r.destination)).toBe(true);
  });

  it("puts homepage X-window routes first (cap protection)", () => {
    // Homepage plan is today+30 → today+37 for every origin; the deals plan
    // uses per-destination peak-month Saturdays. The head of the plan must be
    // the homepage window so a binding route cap spends budget there first.
    expect(plan[0].depart).toBe(ymdPlus(30));
    expect(plan[0].returnDate).toBe(ymdPlus(37));
  });

  it("uses local-time (ymdLocal) date keys, matching the pages' read keys", () => {
    // Regression guard for the UTC toISOString() drift: every depart must be
    // derivable from local-time day arithmetic off `today`.
    const valid = new Set(Array.from({ length: 200 }, (_, i) => ymdPlus(i)));
    for (const r of plan) {
      expect(valid.has(r.depart)).toBe(true);
    }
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

describe("buildOriginWarmPlan", () => {
  const routes = buildOriginWarmPlan("DUB", TODAY, 12);

  it("excludes the origin and dedupes (destination, window) pairs", () => {
    expect(routes.every((r) => r.destination !== "DUB")).toBe(true);
    const keys = routes.map((r) => `${r.destination}|${r.depart}|${r.returnDate}`);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it("warms the homepage X window plus the deals first-paint windows", () => {
    expect(routes.some((r) => r.depart === ymdPlus(30))).toBe(true);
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
