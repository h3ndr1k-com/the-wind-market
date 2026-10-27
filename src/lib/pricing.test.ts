// Crash-test harness — Phase 2: mock both APIs, NO network. Asserts the
// narrow-then-price contract: candidate selection makes zero flight calls; only
// Travelpayouts-miss candidates reach Duffel; ≤N priced; every priced result
// carries a real price or an explicit "price unavailable"; never a distance.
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

import { selectCandidates, type CandidateSpot, type OriginRef } from "@/lib/scoring";
import { priceCandidates, priceRouteCore, priceRoutes } from "@/lib/pricing";
import * as tp from "@/lib/__mocks__/travelpayouts";
import * as duffel from "@/lib/__mocks__/duffel";
import type { KiteSpot } from "@/types";

const DEPART = "2026-08-10";
const RETURN = "2026-08-17";
const MONTH = "2026-08";

function spot(id: string, lat: number, lon = 0): KiteSpot {
  return {
    id, locationSlug: id, name: id, country: "Test", lat, lon,
    conditions: ["flat"], skillLevels: ["intermediate"],
    bestMonths: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12],
    nearestAirport: `D${id}`.toUpperCase(),
  };
}
function input(id: string, lat: number, pct: number, avg = 18): CandidateSpot {
  return { spot: spot(id, lat), kiteableDaysPct: pct, rideableDays: 7, avgWindKts: avg };
}

beforeEach(() => {
  tp.__reset();
  duffel.__reset();
});

describe("Phase 2 — selection is flight-call-free", () => {
  it("selectCandidates makes zero Travelpayouts/Duffel calls", () => {
    const inputs = Array.from({ length: 30 }, (_, i) => input(`s${i}`, 5 + (i % 6), 50 + i));
    selectCandidates(inputs, { iata: "YUL", lat: 0, lon: 0 }, { n: 25 });
    expect(tp.__calls.getCurrentCached).toBe(0);
    expect(tp.__calls.getBaseline).toBe(0);
    expect(duffel.__calls.getLiveOffer).toBe(0);
  });
});

describe("Phase 2 — Duffel only on a Travelpayouts miss", () => {
  it("priced candidates with TP coverage never hit Duffel; misses do", async () => {
    const origin: OriginRef = { iata: "YUL", lat: 0, lon: 0 };
    const inputs = Array.from({ length: 10 }, (_, i) => input(`s${i}`, 5 + (i % 5), 60 + i));
    const candidates = selectCandidates(inputs, origin, { n: 25 });

    // Even-indexed candidates get a TP current quote; odd-indexed miss TP.
    let tpHits = 0;
    candidates.forEach((c, i) => {
      const dest = c.spot.nearestAirport;
      tp.__setBaseline(origin.iata, dest, MONTH, { typicalValue: 1000, cheapestSeen: 700, currency: "USD" });
      if (i % 2 === 0) {
        tpHits++;
        tp.__setCurrent(origin.iata, dest, DEPART, RETURN, { value: 500, currency: "USD", numConnections: 1, ticketLink: "https://x" });
      } else {
        // No TP current → orchestrator falls to Duffel.
        duffel.__setOffer(origin.iata, dest, DEPART, RETURN, { value: 650, currency: "USD", numConnections: 1, deepLink: "https://d", offerId: `o${i}`, expiresAt: null });
      }
    });

    const results = await priceCandidates(candidates, origin, DEPART, RETURN);

    // Duffel hit exactly once per TP-current miss (the odd-indexed candidates).
    expect(duffel.__calls.getLiveOffer).toBe(candidates.length - tpHits);
    // ≤ N priced.
    expect(results.length).toBeLessThanOrEqual(25);
    // Every result carries a real current price (all had TP or Duffel data).
    expect(results.every((r) => r.currentValue != null && !r.priceUnavailable)).toBe(true);
    // Deal math wired: 500 vs 1000 typical ⇒ 50% deal flagged.
    const tpPriced = results.filter((r) => r.source === "travelpayouts");
    expect(tpPriced.length).toBeGreaterThan(0);
    expect(tpPriced.every((r) => r.isDeal && r.dealPct === 50)).toBe(true);
    // No distance leaks into the user-facing result.
    for (const r of results) {
      expect(r).not.toHaveProperty("distanceKm");
      expect(r).not.toHaveProperty("estTravelHours");
      expect(r).not.toHaveProperty("rankScore");
    }
  });
});

describe("Phase 2 — clean handling when a candidate has no price at all", () => {
  it("marks priceUnavailable, no badge, no throw", async () => {
    const origin: OriginRef = { iata: "YUL", lat: 0, lon: 0 };
    const candidates = selectCandidates([input("lonely", 8, 70)], origin, { n: 25 });
    const results = await priceCandidates(candidates, origin, DEPART, RETURN);
    expect(results).toHaveLength(1);
    expect(results[0].priceUnavailable).toBe(true);
    expect(results[0].currentValue).toBeNull();
    expect(results[0].isDeal).toBe(false);
    expect(results[0].dealPct).toBeNull();
  });
});

describe("priceRoute / priceRoutes (trending + spot-page path)", () => {
  it("priceRoute returns a real current price + deal vs typical", async () => {
    tp.__setBaseline("YUL", "AUA", MONTH, { typicalValue: 1000, cheapestSeen: 700, currency: "USD" });
    tp.__setCurrent("YUL", "AUA", DEPART, RETURN, { value: 700, currency: "USD", numConnections: 0, ticketLink: "https://x" });
    const r = await priceRouteCore("YUL", "AUA", DEPART, RETURN, MONTH);
    expect(r.currentValue).toBe(700);
    expect(r.baselineValue).toBe(1000);
    expect(r.dealPct).toBe(30);
    expect(r.isDeal).toBe(true);
    expect(r.priceUnavailable).toBe(false);
    expect(r).not.toHaveProperty("distanceKm");
  });

  it("priceRoute falls to Duffel on a Travelpayouts miss", async () => {
    duffel.__setOffer("YUL", "MCT", DEPART, RETURN, { value: 1100, currency: "USD", numConnections: 1, deepLink: "https://d", offerId: "o1", expiresAt: null });
    const r = await priceRouteCore("YUL", "MCT", DEPART, RETURN, MONTH);
    expect(r.currentValue).toBe(1100);
    expect(r.source).toBe("duffel");
    expect(duffel.__calls.getLiveOffer).toBe(1);
  });

  it("can keep scheduled discovery warming cache-only without spending Duffel quota", async () => {
    duffel.__setOffer("YUL", "MCT", DEPART, RETURN, {
      value: 1100,
      currency: "USD",
      numConnections: 1,
      deepLink: "https://d",
      offerId: "o1",
      expiresAt: null,
    });
    const map = await priceRoutes(
      "YUL",
      ["MCT"],
      DEPART,
      RETURN,
      { allowLive: false },
    );
    expect(map.get("MCT")?.priceUnavailable).toBe(true);
    expect(duffel.__calls.getLiveOffer).toBe(0);
  });

  it("priceRoute marks priceUnavailable when no source has data (no fake price)", async () => {
    const r = await priceRouteCore("YUL", "ZZZ", DEPART, RETURN, MONTH);
    expect(r.currentValue).toBeNull();
    expect(r.priceUnavailable).toBe(true);
    expect(r.isDeal).toBe(false);
  });

  it("priceRoutes dedupes dests and returns a map keyed by dest IATA; keeps >1-stop (no candidate gate)", async () => {
    tp.__setCurrent("YUL", "AUA", DEPART, RETURN, { value: 600, currency: "USD", numConnections: 0, ticketLink: "x" });
    tp.__setCurrent("YUL", "CUN", DEPART, RETURN, { value: 800, currency: "USD", numConnections: 2, ticketLink: "x" });
    const map = await priceRoutes("YUL", ["AUA", "CUN", "aua"], DEPART, RETURN);
    expect(map.size).toBe(2);
    expect(map.get("AUA")!.currentValue).toBe(600);
    // 2-stop route is NOT dropped here (unlike priceCandidates) — the user chose it.
    expect(map.get("CUN")!.numConnections).toBe(2);
    expect(map.get("CUN")!.currentValue).toBe(800);
  });

  it("timeBudgetMs returns every dest — real prices for what resolved, unpriced for the rest", async () => {
    // Every dest misses TP, so all fall to a deliberately slow Duffel leg.
    // Budget expires long before the batch could finish.
    const dests = Array.from({ length: 24 }, (_, i) => `D${String(i).padStart(2, "0")}`);
    const realImpl = duffel.getLiveOffer.getMockImplementation()!;
    duffel.getLiveOffer.mockImplementation(async (_o: string, d: string) => {
      duffel.__calls.getLiveOffer++;
      await new Promise((r) => setTimeout(r, 120));
      return { value: 700, currency: "USD", numConnections: 0, deepLink: "https://d", offerId: d, expiresAt: null };
    });

    const startedAt = Date.now();
    const map = await priceRoutes("YUL", dests, DEPART, RETURN, { timeBudgetMs: 150 });
    const elapsed = Date.now() - startedAt;
    duffel.getLiveOffer.mockImplementation(realImpl);

    // Returns within the budget (plus scheduling slack), not after all 24 legs.
    expect(elapsed).toBeLessThan(600);
    // Never drops a dest: the caller gets one entry per requested airport.
    expect(map.size).toBe(dests.length);
    for (const d of dests) {
      const r = map.get(d)!;
      // Each entry is either a real price or an honest "unavailable" — never
      // a half-filled row, and never a modeled estimate posing as a quote.
      if (r.currentValue == null) {
        expect(r.priceUnavailable).toBe(true);
        expect(r.source).toBeNull();
        expect(r.isDeal).toBe(false);
      } else {
        expect(r.priceUnavailable).toBe(false);
      }
    }
    // Budget actually stopped the fan-out rather than running every leg.
    expect(duffel.__calls.getLiveOffer).toBeLessThan(dests.length);
  });

  it("no timeBudgetMs prices every dest to completion (cron path unchanged)", async () => {
    const dests = ["AUA", "CUN", "BON"];
    for (const d of dests) {
      tp.__setCurrent("YUL", d, DEPART, RETURN, { value: 500, currency: "USD", numConnections: 0, ticketLink: "x" });
    }
    const map = await priceRoutes("YUL", dests, DEPART, RETURN);
    expect(map.size).toBe(3);
    expect([...map.values()].every((r) => r.currentValue === 500)).toBe(true);
  });
});

describe("Phase 2 — 50 simulated searches across varied origins", () => {
  it("holds invariants every run", async () => {
    for (let s = 0; s < 50; s++) {
      tp.__reset();
      duffel.__reset();
      const origin: OriginRef = { iata: `O${s}`, lat: s % 45, lon: (s * 3) % 90 };
      // Candidates clustered near the origin (within the 12h gate).
      const inputs = Array.from({ length: 12 }, (_, i) =>
        input(`s${s}_${i}`, (s % 45) + (i % 6), 40 + ((s + i) % 50)),
      );
      const candidates = selectCandidates(inputs, origin, { sortMode: s % 2 ? "wind" : "value", n: 25 });
      // selection: zero flight calls
      expect(tp.__calls.getCurrentCached + tp.__calls.getBaseline + duffel.__calls.getLiveOffer).toBe(0);

      // Give ~70% of candidates a TP quote; rest Duffel.
      candidates.forEach((c, i) => {
        const dest = c.spot.nearestAirport;
        tp.__setBaseline(origin.iata, dest, MONTH, { typicalValue: 900, cheapestSeen: 600, currency: "USD" });
        if (i % 10 < 7) {
          tp.__setCurrent(origin.iata, dest, DEPART, RETURN, { value: 600, currency: "USD", numConnections: 0, ticketLink: "https://x" });
        } else {
          duffel.__setOffer(origin.iata, dest, DEPART, RETURN, { value: 750, currency: "USD", numConnections: 1, deepLink: "https://d", offerId: `o${s}_${i}`, expiresAt: null });
        }
      });

      const results = await priceCandidates(candidates, origin, DEPART, RETURN);
      expect(results.length).toBeLessThanOrEqual(25);
      // Every returned candidate that had data shows a real price.
      expect(results.every((r) => r.currentValue != null)).toBe(true);
    }
  });
});

// MONTH === DEPART.slice(0, 7), so these calls are exactly what the deleted
// priceRoute() wrapper used to forward to priceRouteCore.
describe("estimate fallback — providers miss on a real route", () => {
  it("keeps priceUnavailable semantics, sets estimateUsd, writes no cache", async () => {
    // MRS and TLV are both real, coord-resolvable airports; no TP/Duffel data.
    const pricesCacheEarly = await import("@/lib/flight-prices-cache");
    vi.mocked(pricesCacheEarly.setCurrentPrice).mockClear();
    const r = await priceRouteCore("MRS", "TLV", DEPART, RETURN, MONTH);
    expect(r.priceUnavailable).toBe(true);
    expect(r.currentValue).toBeNull();
    expect(r.isDeal).toBe(false);
    expect(r.dealPct).toBeNull();
    expect(r.estimateUsd).not.toBeNull();
    expect(r.estimateUsd!).toBeGreaterThan(300);
    expect(r.estimateUsd!).toBeLessThan(1000);
    const pricesCache = await import("@/lib/flight-prices-cache");
    expect(vi.mocked(pricesCache.setCurrentPrice)).not.toHaveBeenCalled();
  });

  it("real price present ⇒ no estimate attached", async () => {
    tp.__setBaseline("MRS", "TLV", MONTH, { typicalValue: 700, cheapestSeen: 500, currency: "USD" });
    tp.__setCurrent("MRS", "TLV", DEPART, RETURN, { value: 480, currency: "USD", numConnections: 0, ticketLink: "https://x" });
    const r = await priceRouteCore("MRS", "TLV", DEPART, RETURN, MONTH);
    expect(r.priceUnavailable).toBe(false);
    expect(r.currentValue).toBe(480);
    expect(r.estimateUsd).toBeNull();
  });

  it("prefers Travelpayouts month baseline over the distance curve for estimateUsd", async () => {
    tp.__setBaseline("YUL", "SID", MONTH, {
      typicalValue: 2100,
      cheapestSeen: 1800,
      currency: "USD",
    });
    const r = await priceRouteCore("YUL", "SID", DEPART, RETURN, MONTH);
    expect(r.priceUnavailable).toBe(true);
    expect(r.currentValue).toBeNull();
    expect(r.estimateUsd).toBe(2100);
  });
});

describe("paid-provider budget", () => {
  it("skips Travelpayouts and Duffel when allowProviders is false", async () => {
    tp.__setCurrent("YUL", "AUA", DEPART, RETURN, { value: 100, currency: "USD", numConnections: 0, ticketLink: "https://x" });
    duffel.__setOffer("YUL", "AUA", DEPART, RETURN, {
      value: 100,
      currency: "USD",
      numConnections: 0,
      deepLink: "https://d",
      offerId: "o",
      expiresAt: null,
    });
    const beforeTp = tp.__calls.getCurrentCached;
    const beforeDuffel = duffel.__calls.getLiveOffer;
    const r = await priceRouteCore("YUL", "AUA", DEPART, RETURN, MONTH, undefined, true, false);
    expect(r.priceUnavailable).toBe(true);
    expect(tp.__calls.getCurrentCached).toBe(beforeTp);
    expect(duffel.__calls.getLiveOffer).toBe(beforeDuffel);
  });
});
