// Crash-test harness — Phase 3: loop-and-goal. Runs the full narrow-then-price
// pipeline over ~410 synthetic spots from YUL and asserts the GOAL:
//   - candidate selection < 1s with zero live flight calls
//   - every result has a REAL price OR explicit "price unavailable" (no distance)
//   - deal badges only when deal_pct >= threshold AND typical valid
//   - #1 "value" from YUL is <2-stop AND within the 12h gate
//   - "wind" vs "value" produce different, sane orderings
//   - no result re-sorts after first paint
import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("@/lib/route-baselines-cache", () => ({
  getBaseline: vi.fn(async () => null),
  setBaseline: vi.fn(async () => {}),
}));
vi.mock("@/lib/flight-prices-cache", () => ({
  getCurrentPrice: vi.fn(async () => null),
  setCurrentPrice: vi.fn(async () => {}),
}));
vi.mock("@/lib/travelpayouts");
vi.mock("@/lib/duffel");

import {
  selectCandidates,
  estimateTravelHours,
  MAX_TRAVEL_HOURS,
  type CandidateSpot,
} from "@/lib/scoring";
import { priceCandidates, DEAL_THRESHOLD_PCT } from "@/lib/pricing";
import { getOriginRef } from "@/lib/origin-coords";
import { haversineDistance } from "@/lib/utils";
import * as tp from "@/lib/__mocks__/travelpayouts";
import * as duffel from "@/lib/__mocks__/duffel";
import type { KiteSpot } from "@/types";

const DEPART = "2026-08-10";
const RETURN = "2026-08-17";
const MONTH = "2026-08";
const YUL = getOriginRef("YUL")!;

function spot(id: string, lat: number, lon: number): KiteSpot {
  return {
    id, locationSlug: id, name: id, country: "Test", lat, lon,
    conditions: ["flat"], skillLevels: ["intermediate"],
    bestMonths: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12],
    nearestAirport: id.toUpperCase().slice(0, 4),
  };
}
function input(id: string, lat: number, lon: number, pct: number, avg: number): CandidateSpot {
  return { spot: spot(id, lat, lon), kiteableDaysPct: pct, rideableDays: 7, avgWindKts: avg };
}

// ~410 spots: a field of moderate North-American spots + two standouts.
function buildField(): CandidateSpot[] {
  const field: CandidateSpot[] = [];
  for (let i = 0; i < 408; i++) {
    // Scatter around eastern North America (all within the 12h gate from YUL).
    const lat = 30 + (i % 18);
    const lon = -90 + (i % 25);
    field.push(input(`s${i}`, lat, lon, 35 + (i % 30), 14 + (i % 8)));
  }
  // A near, high-value spot (should win "value").
  field.push(input("local_great", 43, -70, 68, 20));
  // A far-but-within-gate epic-wind spot (should win "wind", lose "value").
  field.push(input("epic_far", 16.27, -61.53, 99, 27)); // Guadeloupe-ish
  return field;
}

beforeEach(() => {
  tp.__reset();
  duffel.__reset();
});

describe("Phase 3 — GOAL", () => {
  it("candidate selection is < 1s and makes zero live flight calls", () => {
    const field = buildField();
    const t0 = Date.now();
    const candidates = selectCandidates(field, YUL, { sortMode: "value", n: 25 });
    const elapsed = Date.now() - t0;
    expect(elapsed).toBeLessThan(1000);
    expect(candidates.length).toBe(25);
    expect(tp.__calls.getCurrentCached + tp.__calls.getBaseline + duffel.__calls.getLiveOffer).toBe(0);
  });

  it("'wind' and 'value' produce different, sane orderings", () => {
    const field = buildField();
    const value = selectCandidates(field, YUL, { sortMode: "value", n: 25 });
    const wind = selectCandidates(field, YUL, { sortMode: "wind", n: 25 });
    expect(value.map((c) => c.spot.id)).not.toEqual(wind.map((c) => c.spot.id));
    // Wind mode surfaces the epic far spot at #1; value mode does not.
    expect(wind[0].spot.id).toBe("epic_far");
    expect(value[0].spot.id).not.toBe("epic_far");
  });

  it("#1 'value' result from YUL is within the 12h gate and ≤2-stop", async () => {
    const field = buildField();
    const candidates = selectCandidates(field, YUL, { sortMode: "value", n: 25 });
    // Price everything with a 1-stop quote.
    for (const c of candidates) {
      const dest = c.spot.nearestAirport;
      tp.__setCurrent(YUL.iata, dest, DEPART, RETURN, { value: 500, currency: "USD", numConnections: 1, ticketLink: "https://x" });
    }
    const results = await priceCandidates(candidates, YUL, DEPART, RETURN);
    const top = results[0];
    expect(top).toBeTruthy();
    // ≤2 stops (product Duffel ceiling).
    expect(top.numConnections == null || top.numConnections <= 2).toBe(true);
    // Within the 12h gate.
    const s = candidates.find((c) => c.spot.id === top.spotId)!.spot;
    expect(estimateTravelHours(haversineDistance(YUL.lat, YUL.lon, s.lat, s.lon))).toBeLessThanOrEqual(MAX_TRAVEL_HOURS);
  });

  it("every result has a real price or explicit price-unavailable; no distance fields", async () => {
    const field = buildField();
    const candidates = selectCandidates(field, YUL, { sortMode: "value", n: 25 });
    // Give all but one a quote; leave one to prove the unavailable path.
    candidates.forEach((c, i) => {
      if (i === candidates.length - 1) return;
      tp.__setCurrent(YUL.iata, c.spot.nearestAirport, DEPART, RETURN, { value: 480, currency: "USD", numConnections: 0, ticketLink: "https://x" });
    });
    const results = await priceCandidates(candidates, YUL, DEPART, RETURN);
    for (const r of results) {
      const hasReal = r.currentValue != null && !r.priceUnavailable;
      const explicitlyUnavailable = r.priceUnavailable && r.currentValue == null;
      expect(hasReal || explicitlyUnavailable).toBe(true);
      expect(r).not.toHaveProperty("distanceKm");
      expect(r).not.toHaveProperty("estTravelHours");
    }
  });

  it("deal badges only when deal_pct >= threshold AND typical is valid", async () => {
    const field = buildField();
    const candidates = selectCandidates(field, YUL, { sortMode: "value", n: 25 }).slice(0, 3);
    const [a, b, c] = candidates;
    // a: strong deal (typical 1000, current 500 ⇒ 50%).
    tp.__setBaseline(YUL.iata, a.spot.nearestAirport, MONTH, { typicalValue: 1000, cheapestSeen: 600, currency: "USD" });
    tp.__setCurrent(YUL.iata, a.spot.nearestAirport, DEPART, RETURN, { value: 500, currency: "USD", numConnections: 0, ticketLink: "x" });
    // b: weak discount (typical 1000, current 950 ⇒ 5%), below threshold.
    tp.__setBaseline(YUL.iata, b.spot.nearestAirport, MONTH, { typicalValue: 1000, cheapestSeen: 900, currency: "USD" });
    tp.__setCurrent(YUL.iata, b.spot.nearestAirport, DEPART, RETURN, { value: 950, currency: "USD", numConnections: 0, ticketLink: "x" });
    // c: no baseline (typical missing) → never a badge even though it's cheap.
    tp.__setCurrent(YUL.iata, c.spot.nearestAirport, DEPART, RETURN, { value: 200, currency: "USD", numConnections: 0, ticketLink: "x" });

    const results = await priceCandidates(candidates, YUL, DEPART, RETURN);
    const byId = new Map(results.map((r) => [r.spotId, r]));
    expect(byId.get(a.spot.id)!.isDeal).toBe(true);
    expect(byId.get(a.spot.id)!.dealPct).toBe(50);
    expect(byId.get(b.spot.id)!.isDeal).toBe(false);
    expect(byId.get(c.spot.id)!.isDeal).toBe(false);
    expect(byId.get(c.spot.id)!.dealPct).toBeNull();
    expect(DEAL_THRESHOLD_PCT).toBe(25);
  });

  it("no result re-sorts after first paint (price order follows selection order)", async () => {
    const field = buildField();
    const candidates = selectCandidates(field, YUL, { sortMode: "value", n: 25 });
    for (const c of candidates) {
      tp.__setCurrent(YUL.iata, c.spot.nearestAirport, DEPART, RETURN, { value: 500, currency: "USD", numConnections: 0, ticketLink: "x" });
    }
    const results = await priceCandidates(candidates, YUL, DEPART, RETURN);
    // Result ids must be a subsequence of the selection order (no reshuffle).
    const selOrder = candidates.map((c) => c.spot.id);
    const resOrder = results.map((r) => r.spotId);
    let j = 0;
    for (const id of resOrder) {
      const at = selOrder.indexOf(id, j);
      expect(at).toBeGreaterThanOrEqual(j);
      j = at + 1;
    }
  });
});
