import { describe, expect, it } from "vitest";
import {
  calculateBestValueScore,
  compareDealMetrics,
  fareAffordability01,
  HEADLINE_RIDE_PCT,
  rankAdjustedFare,
  rankBestValueTwoStage,
  mergeWindValueDisplayOrder,
  publishDealPage,
  sortRowsByDisplayedWindValue,
  takeVisibleDealPage,
  rideableHoursPer100,
  STOP_RANK_PENALTY_PER_STOP,
  type DealSortMetrics,
} from "./deal-sort";
import { getOriginRef } from "./origin-coords";
import { calculateWindDealScore, scoreProximity } from "./scoring";
import type { KiteSpot } from "@/types";

const row = (over: Partial<DealSortMetrics> = {}): DealSortMetrics => ({
  id: "a",
  name: "Aruba",
  ridePct: 70,
  windValueSort: 3.5,
  discountPct: 0,
  price: 700,
  ...over,
});

function spot(
  id: string,
  lat: number,
  lon: number,
  country: string,
): KiteSpot {
  return {
    id,
    locationSlug: id,
    name: id,
    country,
    lat,
    lon,
    conditions: ["flat"],
    skillLevels: ["intermediate"],
    bestMonths: [8],
    nearestAirport: id.toUpperCase().slice(0, 3),
  };
}

const nyc = { lat: 40.6413, lon: -73.7781 };
const london = { lat: 51.47, lon: -0.4543 };
const montreal = { lat: 45.4706, lon: -73.7408 };

function metricsFromDeal(input: {
  id: string;
  name: string;
  ridePct: number;
  price: number | null;
  discountPct?: number;
  proximityScore?: number;
}): DealSortMetrics {
  const score = calculateWindDealScore({
    ridePct: input.ridePct,
    flightCost: input.price,
    discountPct: input.discountPct ?? 0,
  });
  return {
    id: input.id,
    name: input.name,
    ridePct: input.ridePct,
    windValueSort: score.displayStars,
    discountPct: input.discountPct ?? 0,
    price: input.price,
    proximityScore: input.proximityScore,
  };
}

describe("rideableHoursPer100 (API-only helper)", () => {
  it("returns a literal rideable-hours-per-100 value", () => {
    expect(rideableHoursPer100({ ridePct: 70, tripDays: 7, price: 700 })).toBeCloseTo(7);
  });

  it("does not invent a value without a usable price", () => {
    expect(rideableHoursPer100({ ridePct: 70, tripDays: 7, price: null })).toBeNull();
    expect(rideableHoursPer100({ ridePct: 70, tripDays: 7, price: 0 })).toBeNull();
  });
});

describe("fareAffordability01", () => {
  it("scores cheap fares higher than long-haul fares", () => {
    expect(fareAffordability01(250)).toBeGreaterThan(fareAffordability01(520));
    expect(fareAffordability01(520)).toBeGreaterThan(fareAffordability01(900));
    expect(fareAffordability01(900)).toBeGreaterThan(fareAffordability01(1750));
  });
});

describe("rankAdjustedFare (stop penalty)", () => {
  it("leaves nonstop and unknown-stop fares unchanged", () => {
    expect(rankAdjustedFare(400, 0)).toBe(400);
    expect(rankAdjustedFare(400, null)).toBe(400);
    expect(rankAdjustedFare(400, undefined)).toBe(400);
  });

  it("inflates fare by STOP_RANK_PENALTY_PER_STOP per stop", () => {
    expect(STOP_RANK_PENALTY_PER_STOP).toBe(0.25);
    expect(rankAdjustedFare(400, 1)).toBe(500);
    expect(rankAdjustedFare(400, 2)).toBe(600);
  });

  it("Best Deals does not let a cheap 2-stop beat a fairer nonstop on sticker price", () => {
    const twoStopCheap = row({
      id: "multi",
      name: "Two-stop bargain",
      price: 400,
      stops: 2,
      windValueSort: 4.0,
    });
    const nonstopFair = row({
      id: "direct",
      name: "Nonstop",
      price: 520,
      stops: 0,
      windValueSort: 3.9,
    });
    // Adjusted: 400*1.5=600 > 520 → nonstop ranks better on Best Deals.
    expect(compareDealMetrics("bestPrice", nonstopFair, twoStopCheap)).toBeLessThan(0);
  });

  it("Best Value Wind Value with stop-adjusted cost demotes multi-stop steals", () => {
    const ridePct = 70;
    const twoStopStars = calculateWindDealScore({
      ridePct,
      flightCost: rankAdjustedFare(400, 2),
    });
    const nonstopStars = calculateWindDealScore({
      ridePct,
      flightCost: rankAdjustedFare(520, 0),
    });
    expect(nonstopStars.sortValue).toBeGreaterThan(twoStopStars.sortValue);
    const twoStop = row({
      id: "multi",
      price: 400,
      stops: 2,
      windValueSort: twoStopStars.sortValue,
      ridePct,
    });
    const nonstop = row({
      id: "direct",
      price: 520,
      stops: 0,
      windValueSort: nonstopStars.sortValue,
      ridePct,
    });
    expect(compareDealMetrics("windValue", nonstop, twoStop)).toBeLessThan(0);
  });
});

describe("calculateBestValueScore (legacy blend helper)", () => {
  it("mixes proximity, wind, and cheap fare from NYC so Vietnam does not beat nearer spots", () => {
    const vietnam = calculateBestValueScore({
      ridePct: 92,
      price: 1750,
      proximityScore: scoreProximity(spot("vietnam", 11.04, 108.42, "Vietnam"), nyc),
    });
    const mexico = calculateBestValueScore({
      ridePct: 70,
      price: 520,
      proximityScore: scoreProximity(spot("mexico", 24.0, -110.0, "Mexico"), nyc),
    });
    const ecuador = calculateBestValueScore({
      ridePct: 78,
      price: 780,
      proximityScore: scoreProximity(spot("ecuador", -2.2, -80.97, "Ecuador"), nyc),
    });
    expect(mexico).toBeGreaterThan(vietnam);
    expect(ecuador).toBeGreaterThan(vietnam);
    expect(mexico).toBeGreaterThan(ecuador);
  });

  it("lets a cheap, very windy far spot beat a nearby calm one", () => {
    const farBargain = calculateBestValueScore({
      ridePct: 95,
      price: 220,
      proximityScore: 8,
    });
    const nearbyCalm = calculateBestValueScore({
      ridePct: 32,
      price: 700,
      proximityScore: 70,
    });
    expect(farBargain).toBeGreaterThan(nearbyCalm);
  });

  it("renormalizes when fare is missing instead of treating it as free", () => {
    const withFare = calculateBestValueScore({
      ridePct: 70,
      price: 500,
      proximityScore: 80,
    });
    const noFare = calculateBestValueScore({
      ridePct: 70,
      price: null,
      proximityScore: 80,
    });
    expect(Number.isFinite(noFare)).toBe(true);
    expect(noFare).not.toBe(withFare);
  });
});

describe("Best Value ranks by displayed Wind Value", () => {
  it("ranks Aruba 5.0 above Cap-aux-Meules 4.7 above Longmen 3.8 (YUL bug)", () => {
    // Hendrik YUL → Best Value: Cap (closer) was #01 above Aruba 5.0 — wrong.
    const aruba = row({
      id: "aua",
      name: "Aruba",
      ridePct: 85,
      windValueSort: 5.0,
      price: 900,
      proximityScore: scoreProximity(
        spot("aruba", 12.5, -70.0, "Aruba"),
        montreal,
      ),
    });
    const capAuxMeules = row({
      id: "yzd",
      name: "Cap-aux-Meules",
      ridePct: 62,
      windValueSort: 4.7,
      price: 400,
      proximityScore: scoreProximity(
        spot("cap-aux-meules", 47.38, -61.86, "Canada"),
        montreal,
      ),
    });
    const longmen = row({
      id: "szx",
      name: "Longmen",
      ridePct: 48,
      windValueSort: 3.8,
      price: 1400,
      proximityScore: scoreProximity(
        spot("longmen", 22.7, 114.6, "China"),
        montreal,
      ),
    });

    expect(capAuxMeules.proximityScore!).toBeGreaterThan(aruba.proximityScore!);
    expect(compareDealMetrics("windValue", aruba, capAuxMeules)).toBeLessThan(0);
    expect(compareDealMetrics("windValue", capAuxMeules, longmen)).toBeLessThan(0);

    const ranked = rankBestValueTwoStage(
      [capAuxMeules, longmen, aruba],
      (r) => r,
    ).map((r) => r.id);
    expect(ranked).toEqual(["aua", "yzd", "szx"]);
  });

  it("uses displayStars from calculateWindDealScore as the sort key", () => {
    // Same fare band so wind quality drives displayStars (Aruba > Cap).
    const aruba = metricsFromDeal({
      id: "aua",
      name: "Aruba",
      ridePct: 90,
      price: 500,
      proximityScore: 25,
    });
    const cap = metricsFromDeal({
      id: "yzd",
      name: "Cap-aux-Meules",
      ridePct: 65,
      price: 500,
      proximityScore: 55,
    });
    expect(aruba.windValueSort).toBeGreaterThan(cap.windValueSort);
    expect(compareDealMetrics("windValue", aruba, cap)).toBeLessThan(0);
  });

  it("breaks equal Wind Value ties by cheaper fare first, then ridePct, then proximity", () => {
    const equalStars = 4.5;
    // Same stars + different fares: cheapest wins even when the dearer card is windier.
    const windierButDear = row({
      id: "a",
      name: "A",
      ridePct: 80,
      windValueSort: equalStars,
      price: 600,
      proximityScore: 10,
    });
    const calmerButCheaper = row({
      id: "b",
      name: "B",
      ridePct: 70,
      windValueSort: equalStars,
      price: 300,
      proximityScore: 90,
    });
    expect(compareDealMetrics("windValue", calmerButCheaper, windierButDear)).toBeLessThan(0);

    const cheaper = row({
      id: "cheap",
      name: "Cheap",
      ridePct: 70,
      windValueSort: equalStars,
      price: 400,
      proximityScore: 10,
    });
    const pricey = row({
      id: "pricey",
      name: "Pricey",
      ridePct: 70,
      windValueSort: equalStars,
      price: 900,
      proximityScore: 90,
    });
    expect(compareDealMetrics("windValue", cheaper, pricey)).toBeLessThan(0);

    // Equal fare → windier ridePct, then closer proximity.
    const windier = row({
      id: "windy",
      name: "Windy",
      ridePct: 80,
      windValueSort: equalStars,
      price: 500,
      proximityScore: 10,
    });
    const calmer = row({
      id: "calm",
      name: "Calm",
      ridePct: 70,
      windValueSort: equalStars,
      price: 500,
      proximityScore: 90,
    });
    expect(compareDealMetrics("windValue", windier, calmer)).toBeLessThan(0);

    const closer = row({
      id: "near",
      name: "Near",
      ridePct: 70,
      windValueSort: equalStars,
      price: 500,
      proximityScore: 80,
    });
    const farther = row({
      id: "far",
      name: "Far",
      ridePct: 70,
      windValueSort: equalStars,
      price: 500,
      proximityScore: 20,
    });
    expect(compareDealMetrics("windValue", closer, farther)).toBeLessThan(0);
  });

  it("ranks equal-wind Caribbean cards cheapest-first because cheaper fares score higher", () => {
    const aruba = metricsFromDeal({
      id: "aua",
      name: "Aruba",
      ridePct: 54,
      price: 1131,
      proximityScore: 20,
    });
    const antigua = metricsFromDeal({
      id: "anu",
      name: "Antigua and Barbuda",
      ridePct: 54,
      price: 1000,
      proximityScore: 20,
    });
    const union = metricsFromDeal({
      id: "uni",
      name: "Union Island",
      ridePct: 54,
      price: 1020,
      proximityScore: 20,
    });
    expect(antigua.windValueSort).toBeGreaterThan(union.windValueSort);
    expect(union.windValueSort).toBeGreaterThan(aruba.windValueSort);
    const ranked = rankBestValueTwoStage(
      [aruba, antigua, union],
      (r) => r,
    ).map((r) => r.id);
    expect(ranked).toEqual(["anu", "uni", "aua"]);
  });

  it("does not let proximity bury a higher Wind Value card", () => {
    const highStarsFar = row({
      id: "far",
      name: "Far 5.0",
      ridePct: 88,
      windValueSort: 5.0,
      price: 1200,
      proximityScore: 5,
    });
    const lowerStarsNear = row({
      id: "near",
      name: "Near 4.2",
      ridePct: 70,
      windValueSort: 4.2,
      price: 350,
      proximityScore: 95,
    });
    expect(compareDealMetrics("windValue", highStarsFar, lowerStarsNear)).toBeLessThan(0);
  });
});

describe("worldwide Best Value order", () => {
  const italySpot = spot("porto-pollo", 41.18, 9.32, "Italy");
  const tarifaSpot = spot("tarifa", 36.01, -5.6, "Spain");
  const vietnamSpot = spot("mui-ne", 11.04, 108.42, "Vietnam");
  const chileSpot = spot("rinconada", -32.83, -71.53, "Chile");
  const mexicoSpot = spot("los-barriles", 24.0, -110.0, "Mexico");
  const virginiaSpot = spot("virginia-beach", 36.85, -75.98, "United States");

  const catalog = (origin: { lat: number; lon: number }): DealSortMetrics[] => [
    metricsFromDeal({
      id: "olb",
      name: "Italy",
      ridePct: 68,
      price: 180,
      proximityScore: scoreProximity(italySpot, origin),
    }),
    metricsFromDeal({
      id: "tar",
      name: "Tarifa",
      ridePct: 80,
      price: 220,
      proximityScore: scoreProximity(tarifaSpot, origin),
    }),
    metricsFromDeal({
      id: "sgn",
      name: "Vietnam",
      ridePct: 92,
      price: 1650,
      proximityScore: scoreProximity(vietnamSpot, origin),
    }),
    metricsFromDeal({
      id: "scl",
      name: "Chile",
      ridePct: 90,
      price: 1100,
      proximityScore: scoreProximity(chileSpot, origin),
    }),
    metricsFromDeal({
      id: "sjd",
      name: "Mexico",
      ridePct: 72,
      price: 520,
      proximityScore: scoreProximity(mexicoSpot, origin),
    }),
    metricsFromDeal({
      id: "orf",
      name: "Virginia Beach",
      ridePct: 70,
      price: 370,
      proximityScore: scoreProximity(virginiaSpot, origin),
    }),
  ];

  it("orders by Wind Value DESC and keeps the full set", () => {
    const ranked = rankBestValueTwoStage(catalog(london), (r) => r);
    const ids = ranked.map((r) => r.id);
    expect(ids).toEqual(expect.arrayContaining(["olb", "tar", "sgn", "scl", "sjd", "orf"]));
    for (let i = 1; i < ranked.length; i++) {
      expect(ranked[i - 1]!.windValueSort).toBeGreaterThanOrEqual(
        ranked[i]!.windValueSort,
      );
    }
  });

  it("ranks by card Wind Value even when a cheaper closer spot has lower stars", () => {
    const highStarsFar = row({
      id: "aua",
      name: "Aruba",
      ridePct: 85,
      windValueSort: 5.0,
      price: 900,
      proximityScore: 12,
    });
    const lowerStarsNear = row({
      id: "olb",
      name: "Italy",
      ridePct: 68,
      windValueSort: 4.5,
      price: 180,
      proximityScore: 70,
    });
    const ranked = rankBestValueTwoStage(
      [lowerStarsNear, highStarsFar],
      (r) => r,
    ).map((r) => r.id);
    expect(ranked).toEqual(["aua", "olb"]);
  });

  it("keeps Vietnam in the set when climatology listed it first", () => {
    const windFirst = [...catalog(london)].sort((a, b) => b.ridePct - a.ridePct);
    expect(windFirst[0]?.id).toBe("sgn");
    const ranked = rankBestValueTwoStage(windFirst, (r) => r).map((r) => r.id);
    expect(ranked).toContain("sgn");
  });

  it("ranks a 52% nearby spot below headline Caribbean and Cape Verde wind", () => {
    const madeleine = metricsFromDeal({
      id: "yzd",
      name: "Iles de la Madeleine",
      ridePct: 52,
      price: 400,
      proximityScore: 40,
    });
    const belize = metricsFromDeal({
      id: "bze",
      name: "Belize",
      ridePct: 68,
      price: 900,
      proximityScore: 12,
    });
    const capeVerde = metricsFromDeal({
      id: "sid",
      name: "Cape Verde",
      ridePct: 80,
      price: 700,
      proximityScore: 18,
    });
    const ranked = rankBestValueTwoStage(
      [madeleine, belize, capeVerde],
      (r) => r,
    ).map((r) => r.id);
    expect(ranked.indexOf("yzd")).toBeGreaterThan(ranked.indexOf("bze"));
    expect(ranked.indexOf("yzd")).toBeGreaterThan(ranked.indexOf("sid"));
    expect(ranked[ranked.length - 1]).toBe("yzd");
  });

  it("never lets lower Wind Value outrank higher on proximity alone", () => {
    expect(HEADLINE_RIDE_PCT).toBe(60);
    // Explicit card stars (same fare band) — proximity must not invert 4.8 vs 3.5.
    const near = row({
      id: "near",
      name: "Near",
      ridePct: 58,
      windValueSort: 3.5,
      price: 300,
      proximityScore: 95,
    });
    const far = row({
      id: "far",
      name: "Far",
      ridePct: 62,
      windValueSort: 4.8,
      price: 1400,
      proximityScore: 8,
    });
    expect(compareDealMetrics("windValue", far, near)).toBeLessThan(0);
  });

  it("ranks a far cheap windy Sri Lanka trip above nearby 52% Canada", () => {
    const canada = metricsFromDeal({
      id: "yzd",
      name: "Iles de la Madeleine",
      ridePct: 52,
      price: 350,
      proximityScore: 45,
    });
    const sriLanka = metricsFromDeal({
      id: "cmb",
      name: "Kalpitiya",
      ridePct: 85,
      price: 450,
      proximityScore: 5,
    });
    expect(sriLanka.windValueSort).toBeGreaterThan(canada.windValueSort);
    expect(compareDealMetrics("windValue", sriLanka, canada)).toBeLessThan(0);
  });
});

describe("Berlin origin", () => {
  it("resolves BER to Brandenburg coordinates", () => {
    const ber = getOriginRef("BER");
    expect(ber).toEqual({ iata: "BER", lat: 52.3667, lon: 13.5033 });
  });
});

describe("compareDealMetrics", () => {
  it("sorts Most Wind by riding percentage", () => {
    expect(compareDealMetrics("windOnly", row(), row({ id: "b", ridePct: 80 }))).toBeGreaterThan(0);
  });

  it("sorts Best Deals by cheapest absolute fare first", () => {
    const priceyDeal = row({ id: "deal", discountPct: 40, price: 900 });
    const cheap = row({ id: "cheap", discountPct: 0, price: 300 });
    expect(compareDealMetrics("bestPrice", cheap, priceyDeal)).toBeLessThan(0);
  });

  it("Best Value follows Wind Value even when fare is missing; Best Deals still sinks missing fares", () => {
    const unavailablePerfectWind = row({
      id: "missing",
      ridePct: 100,
      windValueSort: 5,
      price: null,
    });
    const quotedWindy = row({
      id: "quoted",
      ridePct: 80,
      windValueSort: 3.8,
      price: 900,
    });
    // Best Value: 5.0 beats 3.8 regardless of quote presence.
    expect(compareDealMetrics("windValue", unavailablePerfectWind, quotedWindy)).toBeLessThan(0);
    expect(compareDealMetrics("bestPrice", unavailablePerfectWind, quotedWindy)).toBeGreaterThan(0);
    expect(compareDealMetrics("windOnly", unavailablePerfectWind, quotedWindy)).toBeLessThan(0);
  });

  it("ranks Best Value by Wind Value so Vietnam 5.0 beats Mexico 4.2", () => {
    const vietnam: DealSortMetrics = {
      id: "sgn",
      name: "Vietnam",
      ridePct: 92,
      windValueSort: 5,
      discountPct: 0,
      price: 1750,
      proximityScore: scoreProximity(spot("vietnam", 11.04, 108.42, "Vietnam"), nyc),
    };
    const mexico: DealSortMetrics = {
      id: "sjd",
      name: "Mexico",
      ridePct: 70,
      windValueSort: 4.2,
      discountPct: 0,
      price: 520,
      proximityScore: scoreProximity(spot("mexico", 24.0, -110.0, "Mexico"), nyc),
    };
    const ecuador: DealSortMetrics = {
      id: "gye",
      name: "Ecuador",
      ridePct: 78,
      windValueSort: 4.6,
      discountPct: 0,
      price: 780,
      proximityScore: scoreProximity(spot("ecuador", -2.2, -80.97, "Ecuador"), nyc),
    };
    expect(compareDealMetrics("windValue", vietnam, mexico)).toBeLessThan(0);
    expect(compareDealMetrics("windValue", ecuador, mexico)).toBeLessThan(0);
    expect(compareDealMetrics("windOnly", vietnam, mexico)).toBeLessThan(0);
    expect(compareDealMetrics("bestPrice", mexico, ecuador)).toBeLessThan(0);
    expect(compareDealMetrics("bestPrice", ecuador, vietnam)).toBeLessThan(0);
  });

  it("uses wind, proximity, price, and name as deterministic ties", () => {
    const a = row({ name: "Aruba", price: 500, proximityScore: 80 });
    const b = row({ id: "b", name: "Bonaire", price: 500, proximityScore: 40 });
    expect(compareDealMetrics("windOnly", a, b)).toBeLessThan(0);
  });

  it("breaks equal ridePct ties by proximity when origin is known", () => {
    const closer = row({ id: "near", proximityScore: 90 });
    const farther = row({ id: "far", proximityScore: 20 });
    expect(compareDealMetrics("windOnly", closer, farther)).toBeLessThan(0);
  });
});

describe("sortRowsByDisplayedWindValue", () => {
  it("reorders a frozen id list to match displayed Wind Value descending", () => {
    const frozen = [
      row({ id: "a", windValueSort: 4.2 }),
      row({ id: "b", windValueSort: 3.6 }),
      row({ id: "c", windValueSort: 4.1 }),
    ];
    const sorted = sortRowsByDisplayedWindValue(frozen, (r) => r).map((r) => r.id);
    expect(sorted).toEqual(["a", "c", "b"]);
  });
});

describe("takeVisibleDealPage", () => {
  it("hides no-flight spots and still returns a full page from the next ranked", () => {
    const ranked = [
      { id: "a", hidden: false, windValueSort: 3.8 },
      { id: "b", hidden: true, windValueSort: 3.7 },
      { id: "c", hidden: true, windValueSort: 3.6 },
      { id: "d", hidden: false, windValueSort: 3.5 },
      { id: "e", hidden: false, windValueSort: 3.4 },
      { id: "f", hidden: false, windValueSort: 3.3 },
      { id: "g", hidden: false, windValueSort: 3.2 },
      { id: "h", hidden: false, windValueSort: 3.1 },
      { id: "i", hidden: false, windValueSort: 3.0 },
      { id: "j", hidden: false, windValueSort: 2.9 },
      { id: "k", hidden: false, windValueSort: 2.8 },
      { id: "l", hidden: false, windValueSort: 2.7 },
    ];
    const visible = ranked.filter((r) => !r.hidden);
    const page = takeVisibleDealPage(visible, 10);
    expect(page).toHaveLength(10);
    expect(page.map((r) => r.id)).toEqual([
      "a", "d", "e", "f", "g", "h", "i", "j", "k", "l",
    ]);
    expect(page.some((r) => r.hidden)).toBe(false);
  });

  it("is sorted descending by displayed score across page boundaries", () => {
    const ranked = [
      row({ id: "p1", name: "One", windValueSort: 3.81, price: 900 }),
      row({ id: "p2", name: "Two", windValueSort: 3.58, price: 1302 }),
      row({ id: "p3", name: "Three", windValueSort: 3.51, price: 1448 }),
      row({ id: "p4", name: "Four", windValueSort: 3.33, price: 986 }),
      row({ id: "p5", name: "Five", windValueSort: 2.84, price: 921 }),
    ];
    const sorted = rankBestValueTwoStage(ranked, (r) => r);
    const page1 = takeVisibleDealPage(sorted, 3);
    const page2 = takeVisibleDealPage(sorted, 5).slice(3);
    const acrossPages = [...page1, ...page2];
    expect(acrossPages.map((r) => r.id)).toEqual(["p1", "p2", "p3", "p4", "p5"]);
    for (let i = 1; i < acrossPages.length; i++) {
      expect(acrossPages[i - 1]!.windValueSort).toBeGreaterThan(
        acrossPages[i]!.windValueSort,
      );
    }
  });
});

describe("publishDealPage", () => {
  it("keeps estimate order and backfills hidden slots until fares are final", () => {
    expect(
      publishDealPage({
        previousIds: ["a", "b", "c", "d"],
        previousPageSize: 4,
        rankedIds: ["a", "c", "d", "e", "f"],
        pageSize: 4,
        faresFinal: false,
      }),
    ).toEqual(["a", "c", "d", "e"]);
  });

  it("re-ranks once when fares are final", () => {
    expect(
      publishDealPage({
        previousIds: ["a", "c", "d", "e"],
        previousPageSize: 4,
        rankedIds: ["e", "a", "c", "d"],
        pageSize: 4,
        faresFinal: true,
        alreadyPublishedFinal: false,
      }),
    ).toEqual(["e", "a", "c", "d"]);
  });

  it("does not re-sort again after the fare-final page was published", () => {
    expect(
      publishDealPage({
        previousIds: ["e", "a", "c", "d"],
        previousPageSize: 4,
        rankedIds: ["d", "c", "a", "e", "x"],
        pageSize: 4,
        faresFinal: true,
        alreadyPublishedFinal: true,
      }),
    ).toEqual(["e", "a", "c", "d"]);
  });

  it("freezes the prefix on Load more and appends the next ranked ids", () => {
    expect(
      publishDealPage({
        previousIds: ["e", "a", "c", "d"],
        previousPageSize: 4,
        rankedIds: ["e", "a", "c", "d", "x", "y"],
        pageSize: 6,
        faresFinal: true,
      }),
    ).toEqual(["e", "a", "c", "d", "x", "y"]);
  });
});

describe("mergeWindValueDisplayOrder", () => {
  const sortDesc = (ids: string[]) =>
    [...ids].sort((a, b) => b.localeCompare(a));

  it("full re-sort when at top and not expanded", () => {
    expect(
      mergeWindValueDisplayOrder({
        previousOrder: ["b", "a"],
        cohortIds: ["a", "b", "c"],
        previousVisibleCount: 10,
        nextVisibleCount: 10,
        scrolledDown: false,
        sortIds: sortDesc,
      }),
    ).toEqual(["c", "b", "a"]);
  });

  it("freezes prefix on Load more and sorts only appended ids", () => {
    const order = mergeWindValueDisplayOrder({
      previousOrder: ["d", "c", "b", "a"],
      cohortIds: ["d", "c", "b", "a", "x", "y"],
      previousVisibleCount: 4,
      nextVisibleCount: 6,
      scrolledDown: true,
      sortIds: sortDesc,
    });
    expect(order.slice(0, 4)).toEqual(["d", "c", "b", "a"]);
    expect(order.slice(4)).toEqual(["y", "x"]);
  });

  it("preserves order when scrolled down without expansion", () => {
    expect(
      mergeWindValueDisplayOrder({
        previousOrder: ["b", "a", "c"],
        cohortIds: ["a", "b", "c"],
        previousVisibleCount: 10,
        nextVisibleCount: 10,
        scrolledDown: true,
        sortIds: sortDesc,
      }),
    ).toEqual(["b", "a", "c"]);
  });
});
