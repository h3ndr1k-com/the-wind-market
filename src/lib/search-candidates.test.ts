// Crash-test harness — Phase 1: candidate + deal logic. NO API, NO network.
// Mocks below keep the pricing import tree (Supabase / next-headers) out of the
// node test env; the assertions exercise only pure functions.
import { describe, it, expect, vi } from "vitest";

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
  applyHardGates,
  estimateTravelHours,
  MAX_TRAVEL_HOURS,
  type CandidateSpot,
  type OriginRef,
} from "@/lib/scoring";
import { computeDeal, DEAL_THRESHOLD_PCT } from "@/lib/pricing";
import type { KiteSpot } from "@/types";

const ORIGIN: OriginRef = { iata: "T00", lat: 0, lon: 0 };

function spot(id: string, lat: number, lon = 0): KiteSpot {
  return {
    id,
    locationSlug: id,
    name: id,
    country: "Test",
    lat,
    lon,
    conditions: ["flat"],
    skillLevels: ["intermediate"],
    bestMonths: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12],
    nearestAirport: id.toUpperCase().slice(0, 3),
  };
}

function input(id: string, lat: number, pct: number, avg: number, rideableDays = 7, numConnections?: number): CandidateSpot {
  return { spot: spot(id, lat), kiteableDaysPct: pct, rideableDays, avgWindKts: avg, numConnections };
}

describe("Phase 1 — selectCandidates ordering", () => {
  // near: ~1000km (lat 9), decent wind. far: ~6000km (lat 54), great wind.
  const near = input("near", 9, 60, 18);
  const far = input("far", 54, 95, 25);

  it("'value' mode: a near, decent-wind spot beats a far, great-wind spot", () => {
    const out = selectCandidates([far, near], ORIGIN, { sortMode: "value" });
    expect(out.map((c) => c.spot.id)).toEqual(["near", "far"]);
  });

  it("'wind' mode reverses it: the far, windier spot wins", () => {
    const out = selectCandidates([near, far], ORIGIN, { sortMode: "wind" });
    expect(out.map((c) => c.spot.id)).toEqual(["far", "near"]);
  });

  it("is deterministic across runs", () => {
    const a = selectCandidates([far, near], ORIGIN, { sortMode: "value" });
    const b = selectCandidates([near, far], ORIGIN, { sortMode: "value" });
    expect(a).toEqual(b);
  });

  it("respects N", () => {
    const many = Array.from({ length: 40 }, (_, i) => input(`s${i}`, 5 + (i % 10), 50 + i, 18));
    expect(selectCandidates(many, ORIGIN, { n: 25 })).toHaveLength(25);
  });
});

describe("Phase 1 — hard gates", () => {
  it("excludes a spot with zero rideable days, however windy", () => {
    const dead = input("dead", 9, 100, 30, /*rideableDays*/ 0);
    const out = selectCandidates([dead, input("ok", 9, 40, 16)], ORIGIN);
    expect(out.map((c) => c.spot.id)).not.toContain("dead");
  });

  it("excludes a spot over the ~12h travel gate", () => {
    // lat 80 ≈ 8880km ≈ 13.1h > 12h gate.
    const farTooFar = input("toofar", 80, 100, 30);
    expect(estimateTravelHours(8880) > MAX_TRAVEL_HOURS).toBe(true);
    const out = selectCandidates([farTooFar, input("ok", 9, 40, 16)], ORIGIN);
    expect(out.map((c) => c.spot.id)).not.toContain("toofar");
  });

  it("allows up to 2 connections and excludes >2", () => {
    const threeStop = input("threestop", 9, 90, 25, 7, /*numConnections*/ 3);
    const twoStop = input("twostop", 9, 85, 24, 7, 2);
    const oneStop = input("onestop", 9, 60, 20, 7, 1);
    const out = applyHardGates([threeStop, twoStop, oneStop], ORIGIN).map((c) => c.spot.id);
    expect(out).toContain("onestop");
    expect(out).toContain("twostop");
    expect(out).not.toContain("threestop");
  });

  it("never surfaces distance as a user-facing price (internal only)", () => {
    // The internal Candidate carries distance for ranking; assert it's clearly
    // an internal signal, not labelled as price/cost.
    const [c] = selectCandidates([input("ok", 9, 40, 16)], ORIGIN);
    expect(c).toHaveProperty("distanceKm");
    expect(c).not.toHaveProperty("price");
    expect(c).not.toHaveProperty("cost");
    expect(c).not.toHaveProperty("currentValue");
  });
});

describe("Phase 1 — deal math", () => {
  it("computes deal_pct and flags strong deals", () => {
    expect(computeDeal(1000, 500)).toEqual({ dealPct: 50, isDeal: true });
    expect(DEAL_THRESHOLD_PCT).toBe(25);
  });

  it("does not flag a weak discount below threshold", () => {
    expect(computeDeal(1000, 900)).toEqual({ dealPct: 10, isDeal: false });
  });

  it("never invents a discount: no badge when typical is missing", () => {
    expect(computeDeal(null, 500)).toEqual({ dealPct: null, isDeal: false });
  });

  it("never invents a discount: no badge when current > typical", () => {
    expect(computeDeal(1000, 1200)).toEqual({ dealPct: null, isDeal: false });
  });

  it("current == typical → 0% and no badge", () => {
    expect(computeDeal(1000, 1000)).toEqual({ dealPct: 0, isDeal: false });
  });
});
