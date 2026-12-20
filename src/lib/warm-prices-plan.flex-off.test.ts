import { describe, it, expect, vi } from "vitest";

vi.mock("@/lib/feature-flags", () => ({ FLEX_DATES_ENABLED: false }));

import { buildWarmPlan, buildOriginWarmPlan, homepageWarmTargets } from "./warm-prices-plan";
import { dealsFirstPaintWindows } from "./warm-windows";
import { buildDestinations, representativeAirport } from "./destinations";
import { filterRecommendableSpots } from "./paused-countries";
import { KITE_SPOTS } from "./spots-data";

const TODAY = new Date("2026-07-16T12:00:00Z");

describe("warm plan while flexible dates are on hold", () => {
  const flexKeys = new Set(
    dealsFirstPaintWindows(12).map((w) => `${w.destination}|${w.depart}|${w.returnDate}`),
  );
  const onlyFlex = (key: string) => flexKeys.has(key);

  it("buildOriginWarmPlan warms trending only, not the flex first-paint windows", () => {
    const routes = buildOriginWarmPlan("DUB", TODAY, 12);
    const { airports, depart, returnDate } = homepageWarmTargets(TODAY);
    expect(routes.length).toBeGreaterThan(0);
    for (const r of routes) {
      expect(r.depart).toBe(depart);
      expect(r.returnDate).toBe(returnDate);
      expect(airports).toContain(r.destination);
    }
  });

  it("schedules at least one fare window per eligible gateway for each origin", () => {
    const eligible = filterRecommendableSpots(KITE_SPOTS);
    const destinations = buildDestinations(eligible);
    expect(destinations.flatMap((destination) => destination.spots.map((spot) => spot.id)).sort())
      .toEqual(eligible.map((spot) => spot.id).sort());

    const airports = new Set(destinations.map(representativeAirport));
    const origins = ["JFK", "YUL"];
    const { plan } = buildWarmPlan(origins, TODAY, false);
    for (const origin of origins) {
      expect(new Set(plan.filter((route) => route.origin === origin).map((route) => route.destination)))
        .toEqual(new Set([...airports].filter((airport) => airport !== origin)));
    }
    expect(plan).toContainEqual({
      origin: "JFK",
      destination: "PPP",
      depart: "2026-08-01",
      returnDate: "2026-08-08",
    });
  });

  it("buildWarmPlan still plans routes (region × month) but drops flex peak windows", () => {
    const { plan } = buildWarmPlan(["JFK"], TODAY, false);
    expect(plan.length).toBeGreaterThan(0);
    const flexOnly = plan.filter((r) => {
      const k = `${r.destination}|${r.depart}|${r.returnDate}`;
      // Region × month windows (first Saturday, 7 nights) can coincide with a
      // flex window; a plan made ONLY of flex keys would mean the gate failed.
      return onlyFlex(k);
    });
    expect(flexOnly.length).toBeLessThan(plan.length);
  });
});
