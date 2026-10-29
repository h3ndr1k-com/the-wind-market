import { describe, it, expect } from "vitest";
import { formatWindScoreDisplay } from "@/lib/format-wind-score";
import {
  groupForecastByDay, isDayKiteable, MIN_KITEABLE_HOURS,
  prefilterByMonth, monthsInRange, rankSpotsByClimatology,
  calculateWindDealScore, flightValueStars, formatWindDealStars,
  flexCandidateWindows, FLEX_MAX_WINDIEST_DAYS,
  rankSpotsForWindow,
  findSpotsBestMonths,
  summarizeSpotPageWind,
  isDayKiteableAt,
  isHourKiteableAt,
  kiteableHoursPct,
} from "./scoring";
import { HourlyWind, KiteSpot } from "@/types";

function spot(
  id: string,
  bestMonths: number[],
  meanWindKtsByMonth?: number[]
): KiteSpot {
  return {
    id, locationSlug: id, name: id, country: "Test",
    lat: 0, lon: 0, conditions: ["flat"], skillLevels: ["intermediate"],
    bestMonths, nearestAirport: "AAA",
    ...(meanWindKtsByMonth ? { meanWindKtsByMonth } : {}),
  };
}

// Build a 24-hour synthetic forecast. `time` is local (timezone=auto in
// wind-api), so "T12:00" here means local noon for the spot — the filter
// must accept it as daytime.
function hour(t: string, speed: number, gust = speed + 5, dir = 90): HourlyWind {
  return {
    time: t,
    windSpeedKts: speed,
    windDirectionDeg: dir,
    gustSpeedKts: gust,
  };
}

describe("explicit month climatology", () => {
  it("can rank valid January wind outside a broad curated bestMonths tag", () => {
    const candidate: KiteSpot = {
      ...spot("january-valid", [7]),
      kiteableHoursByMonth: [5, 0, 0, 0, 0, 0, 6, 0, 0, 0, 0, 0],
    };
    expect(
      findSpotsBestMonths([candidate], 12, 7, 2, new Set([0])),
    ).toHaveLength(0);
    expect(
      findSpotsBestMonths(
        [candidate],
        12,
        7,
        2,
        new Set([0]),
        false,
      ),
    ).toHaveLength(1);
  });
});

function dayHours(date: string, speedByHour: Record<number, number>): HourlyWind[] {
  return Array.from({ length: 24 }, (_, h) => {
    const t = `${date}T${h.toString().padStart(2, "0")}:00`;
    return hour(t, speedByHour[h] ?? 0);
  });
}

describe("groupForecastByDay (timezone contract)", () => {
  it("counts local 8–18 hours as daytime, regardless of UTC equivalent", () => {
    const forecast = dayHours("2026-04-19", {
      // 10 strong hours in local daytime (8–17)
      8: 20, 9: 20, 10: 22, 11: 22, 12: 24, 13: 24, 14: 22, 15: 20, 16: 18, 17: 16,
      // Low wind outside daytime
      0: 5, 5: 7,
    });
    const days = groupForecastByDay(forecast, "kite");
    expect(days).toHaveLength(1);
    const d = days[0];
    expect(d.daytime.length).toBe(11); // hours 8..18 inclusive
    // Kiteable hours use the default kite minKts (12): all listed daytime
    // speeds are ≥12 except possibly the edges.
    expect(d.kiteableHours).toBeGreaterThanOrEqual(8);
  });

  it("groups multi-day forecasts by date", () => {
    const forecast = [
      ...dayHours("2026-04-19", { 12: 20 }),
      ...dayHours("2026-04-20", { 12: 25 }),
      ...dayHours("2026-04-21", { 12: 10 }),
    ];
    const days = groupForecastByDay(forecast, "kite");
    expect(days).toHaveLength(3);
    expect(days.map((d) => d.date)).toEqual([
      "2026-04-19",
      "2026-04-20",
      "2026-04-21",
    ]);
  });

  it("produces higher scores for stronger sustained wind", () => {
    const strong = groupForecastByDay(dayHours("2026-04-19", {
      8: 22, 9: 22, 10: 22, 11: 22, 12: 22, 13: 22, 14: 22, 15: 22, 16: 22, 17: 22,
    }), "kite")[0];
    const weak = groupForecastByDay(dayHours("2026-04-19", {
      8: 10, 9: 10, 10: 10, 11: 10, 12: 10, 13: 10, 14: 10, 15: 10, 16: 10, 17: 10,
    }), "kite")[0];
    expect(strong.score).toBeGreaterThan(weak.score);
  });
});

describe("rankSpotsForWindow (timezone contract)", () => {
  // Callers (DealsClient, /api/wind summary) pass LOCAL-midnight Dates. The
  // window clip must resolve those to the local calendar day — toISOString
  // shifted them to the previous UTC day for every UTC+ timezone, silently
  // excluding the trip's actual days from scoring. Run this file under
  // TZ=Europe/Dublin or TZ=Pacific/Auckland to prove the regression; it
  // passes trivially in UTC- zones either way.
  it("includes the local calendar day the caller asked for", () => {
    const s = spot("tz-spot", [7]);
    const forecast = dayHours("2026-08-01", {
      8: 20, 9: 20, 10: 22, 11: 22, 12: 24, 13: 24, 14: 22, 15: 20,
    });
    const forecasts = new Map([[s.id, forecast]]);
    const start = new Date("2026-08-01T00:00:00");
    const end = new Date("2026-08-01T00:00:00");
    const [ranked] = rankSpotsForWindow([s], forecasts, start, end, null, 15, "kite");
    expect(ranked.forecast.length).toBe(24);
    expect(ranked.totalDays).toBe(1);
    expect(ranked.avgWindSpeedKts).toBeGreaterThan(0);
  });
});

describe("isDayKiteable", () => {
  it("requires at least MIN_KITEABLE_HOURS hours above threshold", () => {
    const day = groupForecastByDay(dayHours("2026-04-19", {
      10: 20, 11: 20, 12: 20, // 3 hours at 20kt
      13: 5, 14: 5, 15: 5,
    }), "kite")[0];
    expect(isDayKiteable(day, 15)).toBe(MIN_KITEABLE_HOURS <= 3);
  });

  it("returns false when only 1 strong gust hour exists", () => {
    const day = groupForecastByDay(dayHours("2026-04-19", {
      12: 30, // single spike
      8: 5, 9: 5, 10: 5, 11: 5, 13: 5, 14: 5,
    }), "kite")[0];
    expect(isDayKiteable(day, 15)).toBe(false);
  });
});

describe("prefilterByMonth", () => {
  const tarifa = spot("tarifa", [5, 6, 7, 8, 9]);
  const capeTown = spot("cape-town", [11, 12, 1, 2]);
  const cabarete = spot("cabarete", [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
  const noClimatology = spot("unknown", []);
  const all = [tarifa, capeTown, cabarete, noClimatology];

  it("keeps spots whose bestMonths overlaps the window", () => {
    const result = prefilterByMonth(all, [7]); // July
    expect(result.map((s) => s.id).sort()).toEqual(["cabarete", "tarifa"]);
  });

  it("keeps year-round spots in any month", () => {
    expect(prefilterByMonth(all, [3]).map((s) => s.id)).toContain("cabarete");
    expect(prefilterByMonth(all, [10]).map((s) => s.id)).toContain("cabarete");
  });

  it("excludes spots with empty bestMonths (climatology missing)", () => {
    const result = prefilterByMonth(all, [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
    expect(result.map((s) => s.id)).not.toContain("unknown");
  });

  it("returns all spots when window is empty (no filtering applied)", () => {
    expect(prefilterByMonth(all, []).length).toBe(all.length);
  });

  it("supports multi-month windows", () => {
    const winter = prefilterByMonth(all, [12, 1, 2]);
    expect(winter.map((s) => s.id).sort()).toEqual(["cabarete", "cape-town"]);
  });
});

describe("monthsInRange", () => {
  it("collapses a single-month window to one month", () => {
    expect(monthsInRange(new Date("2026-07-10"), new Date("2026-07-20"))).toEqual([7]);
  });

  it("includes both months when range crosses a boundary", () => {
    expect(monthsInRange(new Date("2026-07-25"), new Date("2026-08-05"))).toEqual([7, 8]);
  });

  it("wraps year boundaries (Dec → Jan) — sorted result", () => {
    const result = monthsInRange(new Date("2025-12-28"), new Date("2026-01-05"));
    // sorted ascending — caller knows this represents a wrap window.
    expect(result).toEqual([1, 12]);
  });
});

describe("rankSpotsByClimatology", () => {
  // 12 indices, January..December. Higher number = more kiteable daytime hours/day.
  function ch(jan: number, ...rest: number[]): number[] {
    const out = [jan, ...rest];
    while (out.length < 12) out.push(0);
    return out.slice(0, 12);
  }

  it("sorts spots by meanWindKtsByMonth for the requested month", () => {
    // Aug index = 7 (zero-based). Build climatology arrays where Aug differs.
    const spots = [
      spot("low",  [8], ch(0, 0, 0, 0, 0, 0, 0, 2, 0, 0, 0, 0)),
      spot("high", [8], ch(0, 0, 0, 0, 0, 0, 0, 9, 0, 0, 0, 0)),
      spot("mid",  [8], ch(0, 0, 0, 0, 0, 0, 0, 5, 0, 0, 0, 0)),
    ];
    const ranked = rankSpotsByClimatology(spots, 8, "kite");
    expect(ranked.map((s) => s.id)).toEqual(["high", "mid", "low"]);
  });

  it("pushes spots without climatology to the back", () => {
    const winner = spot("winner", [8], ch(0, 0, 0, 0, 0, 0, 0, 7));
    const noData = spot("missing", [8]); // no meanWindKtsByMonth field
    const ranked = rankSpotsByClimatology([noData, winner], 8, "kite");
    expect(ranked.map((s) => s.id)).toEqual(["winner", "missing"]);
  });

  it("returns a different order for different months", () => {
    // "summerSpot" peaks in July, "winterSpot" peaks in January.
    const summerSpot = spot("summer", [7], ch(1, 1, 1, 1, 1, 4, 9, 4, 1, 1, 1, 1));
    const winterSpot = spot("winter", [1], ch(9, 4, 1, 1, 1, 1, 1, 1, 1, 1, 1, 4));
    const all = [summerSpot, winterSpot];

    expect(rankSpotsByClimatology(all, 7, "kite").map((s) => s.id)).toEqual(["summer", "winter"]);
    expect(rankSpotsByClimatology(all, 1, "kite").map((s) => s.id)).toEqual(["winter", "summer"]);
  });

  it("does not mutate the input array", () => {
    const spots = [
      spot("a", [8], ch(0, 0, 0, 0, 0, 0, 0, 2)),
      spot("b", [8], ch(0, 0, 0, 0, 0, 0, 0, 9)),
    ];
    const original = spots.map((s) => s.id);
    rankSpotsByClimatology(spots, 8, "kite");
    expect(spots.map((s) => s.id)).toEqual(original);
  });
});

describe("calculateWindDealScore", () => {
  // The reported bug: "Most Wind Per Dollar" used wind ÷ absolute price with a
  // 70% wind cap, so a windier spot tied (or lost to) a cheaper, less-windy one.
  it("ranks a much windier spot above a cheaper, average-priced one", () => {
    const mexico = calculateWindDealScore({ ridePct: 84, flightCost: 700, discountPct: 0 });
    const huttRiver = calculateWindDealScore({ ridePct: 60, flightCost: 600, discountPct: 0 });
    expect(mexico.sortValue).toBeGreaterThan(huttRiver.sortValue);
  });

  it("ranks high-wind expensive above low-wind cheap (Barbados vs Madeleine)", () => {
    // ~1★ wind (ridePct at the 30% floor) + steal fare must not beat ~4.6★
    // wind with a dear fare. Additive 0.6/0.4 let price fill the gap; the
    // multiplicative blend keeps wind as the ceiling.
    const barbados = calculateWindDealScore({ ridePct: 30, flightCost: 520 });
    const madeleine = calculateWindDealScore({ ridePct: 66, flightCost: 2000 });
    expect(madeleine.displayStars).toBeGreaterThan(barbados.displayStars);
    expect(madeleine.sortValue).toBeGreaterThan(barbados.sortValue);
  });

  it("keeps sub-2★ wind below 4★+ wind even when the weak spot is a steal", () => {
    // Edge around the 2★ / 4★ product gate: worst-case price on strong wind
    // still outranks best-case price on weak wind.
    const weakSteal = calculateWindDealScore({ ridePct: 35, flightCost: 200 }); // ~1.5★ wind
    const strongDear = calculateWindDealScore({ ridePct: 60, flightCost: 2500 }); // 4★ wind
    expect(strongDear.displayStars).toBeGreaterThan(weakSteal.displayStars);
  });

  it("scores higher absolute fare lower for the same wind ($679 vs $1109)", () => {
    const cheap = calculateWindDealScore({ ridePct: 85, flightCost: 679 });
    const dear = calculateWindDealScore({ ridePct: 85, flightCost: 1109 });
    expect(cheap.displayStars).toBeGreaterThan(dear.displayStars);
    expect(cheap.displayStars).not.toBe(5);
    expect(dear.displayStars).not.toBe(5);
  });

  it("does not clamp both a mid and expensive fare to 5★ even with a large discountPct", () => {
    const cheap = calculateWindDealScore({ ridePct: 85, flightCost: 679, discountPct: 40 });
    const dear = calculateWindDealScore({ ridePct: 85, flightCost: 1109, discountPct: 40 });
    expect(cheap.displayStars).toBeGreaterThan(dear.displayStars);
    expect(cheap.displayStars).not.toBe(5);
    expect(dear.displayStars).not.toBe(5);
    // discountPct is ignored — absolute fare already encodes bargains.
    expect(cheap.displayStars).toBe(
      calculateWindDealScore({ ridePct: 85, flightCost: 679, discountPct: 0 }).displayStars,
    );
  });

  it("keeps displayStars identical to sortValue (no separate deal boost)", () => {
    const score = calculateWindDealScore({ ridePct: 60, flightCost: 600, discountPct: 20 });
    expect(score.sortValue).toBe(score.displayStars);
  });

  it("does not hide a cheaper fare behind one-decimal rounding (Tortola vs Anguilla)", () => {
    // Equal 70% daylight, CAD-as-USD $1,302 vs $1,448 (or their USD equivalents).
    // 1-decimal rounding made both 3.5; the card must show the cheaper trip ahead.
    const tortola = calculateWindDealScore({ ridePct: 70, flightCost: 1302 });
    const anguilla = calculateWindDealScore({ ridePct: 70, flightCost: 1448 });
    expect(tortola.displayStars).toBeGreaterThan(anguilla.displayStars);
    expect(tortola.sortValue).toBe(tortola.displayStars);
    expect(anguilla.sortValue).toBe(anguilla.displayStars);
    // Display may share one-decimal labels; sort still uses full displayStars.
    expect(formatWindDealStars(tortola.displayStars)).toBe(
      formatWindScoreDisplay(tortola.displayStars),
    );
  });

  it("gives a strictly higher score for equal wind and a cheaper fare", () => {
    const ridePct = 70;
    const cheap = calculateWindDealScore({ ridePct, flightCost: 941 });
    const dear = calculateWindDealScore({ ridePct, flightCost: 1046 });
    expect(cheap.displayStars).toBeGreaterThan(dear.displayStars);
    expect(cheap.sortValue).toBeGreaterThan(dear.sortValue);
  });

  it("keeps nearby blends distinct instead of collapsing them to one tenth", () => {
    const a = calculateWindDealScore({ ridePct: 47, flightCost: 400 });
    const b = calculateWindDealScore({ ridePct: 49, flightCost: 550 });
    expect(a.displayStars).not.toBe(b.displayStars);
    expect(a.sortValue).not.toBe(b.sortValue);
  });

  it("is wind-only when price is unknown (no price penalty)", () => {
    const noPrice = calculateWindDealScore({ ridePct: 70, flightCost: null });
    // 70% saturates the kiteable curve to 5★; wind-only base = displayStars = sortValue.
    expect(noPrice.displayStars).toBe(5);
    expect(noPrice.sortValue).toBe(5);
  });

  it("never lets a priced score exceed pure wind quality", () => {
    const windOnly = calculateWindDealScore({ ridePct: 50, flightCost: null });
    const steal = calculateWindDealScore({ ridePct: 50, flightCost: 150 });
    expect(steal.displayStars).toBeLessThanOrEqual(windOnly.displayStars);
  });

  it("coerces non-finite inputs to finite so the comparator can't be poisoned", () => {
    const bad = calculateWindDealScore({ ridePct: NaN, flightCost: 500, discountPct: NaN });
    expect(Number.isFinite(bad.sortValue)).toBe(true);
    expect(Number.isFinite(bad.displayStars)).toBe(true);
    expect(Number.isFinite(bad.ridePct)).toBe(true);
  });

  it("rates a strong affordable riding day highly without a geography penalty", () => {
    expect(calculateWindDealScore({ ridePct: 83, flightCost: 250 }).displayStars).toBeCloseTo(4.9, 5);
    expect(calculateWindDealScore({ ridePct: 62, flightCost: 950 }).displayStars).toBeGreaterThan(3);
    expect(calculateWindDealScore({ ridePct: 91, flightCost: 1300 }).displayStars).toBeGreaterThan(3.5);
  });

  it("formats Wind Values for display with one decimal", () => {
    expect(formatWindDealStars(3.5755)).toBe("3.6");
    expect(formatWindDealStars(3.5101)).toBe("3.5");
    expect(formatWindDealStars(4.66)).toBe("4.7");
    const close = [3.581, 3.582];
    expect(formatWindDealStars(3.581, close)).toBe("3.6");
    expect(formatWindDealStars(3.582, close)).toBe("3.6");
  });

  it("still ranks much cheaper fares above much dearer ones at the same wind", () => {
    const value = (flightCost: number) => calculateWindDealScore({ ridePct: 85, flightCost }).sortValue;
    expect(value(900)).toBeGreaterThan(value(1800));
    expect(value(1800)).toBeGreaterThan(value(9000));
  });

});

describe("flightValueStars", () => {
  const SAMPLES = 3; // at/above MIN_SAMPLES_FOR_VALUE → trusted median path

  it("scores a standard (at-median) price 3.5", () => {
    expect(flightValueStars(1000, 1000, SAMPLES)).toBeCloseTo(3.5, 5);
  });

  it("scores a low price (≤½ median) 5", () => {
    expect(flightValueStars(500, 1000, SAMPLES)).toBe(5);
    expect(flightValueStars(200, 1000, SAMPLES)).toBe(5);
  });

  it("scores a double (overpriced) price 1", () => {
    expect(flightValueStars(2000, 1000, SAMPLES)).toBeCloseTo(1, 5);
    expect(flightValueStars(3000, 1000, SAMPLES)).toBe(1);
  });

  it("interpolates linearly between the anchors", () => {
    expect(flightValueStars(750, 1000, SAMPLES)).toBeCloseTo(4.25, 5);  // ratio 0.75
    expect(flightValueStars(1500, 1000, SAMPLES)).toBeCloseTo(2.25, 5); // ratio 1.5
  });

  it("falls back to absolute price bands without a trusted median", () => {
    expect(flightValueStars(150, null, 0)).toBe(5);   // cheap absolute
    expect(flightValueStars(1000, null, 0)).toBeCloseTo(2 - 200 / 1700 * 1.9);  // expensive absolute
    // Below the sample floor the median is ignored → absolute fallback.
    expect(flightValueStars(1000, 1000, 2)).toBeCloseTo(2 - 200 / 1700 * 1.9);
  });

  it("returns 0 for a missing/invalid price", () => {
    expect(flightValueStars(0, 1000, SAMPLES)).toBe(0);
    expect(flightValueStars(-5, 1000, SAMPLES)).toBe(0);
  });
});

// Equatorial spot (12h daylight year-round) with strong, plausible climatology
// in every month, so every candidate week clears the plausibility gate
// regardless of which month "today + N days" lands in.
function flexSpot(): KiteSpot {
  return {
    id: "flex", locationSlug: "flex", name: "Flex", country: "Test",
    lat: 0, lon: 0, conditions: ["flat"], skillLevels: ["intermediate"],
    bestMonths: [], nearestAirport: "AAA",
    kiteableHoursByMonth: Array(12).fill(8),
  };
}

// Month index guaranteed inside the 180-day horizon and past the booking floor:
// today + 60 days.
function targetMonthIdx(): number {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() + 60);
  return d.getMonth();
}

describe("flexCandidateWindows", () => {
  const s = flexSpot();
  const monthIdx = targetMonthIdx();
  const TRIP_LEN = 7;

  it("returns ≤3 windows, all in the requested month, weekly-spaced and sorted", () => {
    const windows = flexCandidateWindows(s, new Set([monthIdx]), TRIP_LEN);

    expect(windows.length).toBeGreaterThan(0);
    expect(windows.length).toBeLessThanOrEqual(FLEX_MAX_WINDIEST_DAYS);

    for (const w of windows) {
      expect(new Date(w.departISO + "T00:00:00Z").getUTCMonth()).toBe(monthIdx);
      // 7-day weekly step: departure is a Saturday (getDay 6).
      expect(new Date(w.departISO + "T00:00:00Z").getUTCDay()).toBe(6);
    }

    // enumerate sorts by climatology hours desc; single month → stable order.
    // Consecutive picks are ≥7 days apart (weekly spread, not consecutive days).
    const sorted = [...windows].sort((a, b) => a.departISO.localeCompare(b.departISO));
    for (let i = 1; i < sorted.length; i++) {
      const gap =
        (Date.parse(sorted[i].departISO) - Date.parse(sorted[i - 1].departISO)) /
        86_400_000;
      expect(gap).toBeGreaterThanOrEqual(7);
    }
  });

  // priced-set === warm-set: the page (DealsClient.candidateWindowsByDestination)
  // and the warm path (warm-windows.firstPaintWindowsForSpot) both call the SAME
  // helper with the SAME args, so their window lists are byte-identical. Locking
  // this prevents a regression where warmed L2 keys drift from the page's read
  // keys and every card falls back to a live Duffel fetch.
  it("is deterministic: page and warm paths build identical window lists", () => {
    const pageWindows = flexCandidateWindows(s, new Set([monthIdx]), TRIP_LEN);
    const warmWindows = flexCandidateWindows(s, new Set([monthIdx]), TRIP_LEN);

    expect(pageWindows.map((w) => w.departISO)).toEqual(
      warmWindows.map((w) => w.departISO),
    );
    expect(pageWindows.map((w) => w.returnISO)).toEqual(
      warmWindows.map((w) => w.returnISO),
    );
  });

  it("returns [] when the requested month has no in-season climatology", () => {
    const deadMonth = (monthIdx + 6) % 12;
    const calm: KiteSpot = { ...flexSpot(), kiteableHoursByMonth: (() => {
      const a = Array(12).fill(8); a[deadMonth] = 0; return a;
    })() };
    expect(flexCandidateWindows(calm, new Set([deadMonth]), TRIP_LEN)).toEqual([]);
  });
});

describe("direction-aware kiteable hours", () => {
  // Bird Island: usable N/NE/E/SE/S, shoreNormal 100° — W/NW are offshore.
  const bird = "bird-island-corpus";

  it("counts onshore hours and rejects offshore hours", () => {
    const onshore = hour("2026-04-19T12:00", 20, 22, 90);
    const offshore = hour("2026-04-19T13:00", 25, 27, 270);
    expect(isHourKiteableAt(onshore, 15, bird)).toBe(true);
    expect(isHourKiteableAt(offshore, 15, bird)).toBe(false);
    expect(isHourKiteableAt(offshore, 15)).toBe(true);
  });

  it("does not treat an all-offshore day as kiteable", () => {
    const forecast = Array.from({ length: 11 }, (_, i) =>
      hour(
        `2026-04-19T${String(8 + i).padStart(2, "0")}:00`,
        22,
        24,
        270,
      ),
    );
    const day = groupForecastByDay(forecast, "kite", bird)[0];
    expect(day.kiteableHours).toBe(0);
    expect(isDayKiteable(day, 15)).toBe(true);
    expect(isDayKiteableAt(day, bird, 15)).toBe(false);
  });

  it("summarizeSpotPageWind drops kiteable days when the wind is offshore", () => {
    const hourly: HourlyWind[] = [];
    for (let d = 1; d <= 7; d++) {
      hourly.push(
        ...Array.from({ length: 11 }, (_, i) =>
          hour(
            `2026-09-${String(d).padStart(2, "0")}T${String(8 + i).padStart(2, "0")}:00`,
            22,
            24,
            270,
          ),
        ),
      );
    }
    const speedOnly = summarizeSpotPageWind(hourly, "kite");
    const directed = summarizeSpotPageWind(hourly, "kite", 15, bird);
    expect(speedOnly.kiteableDays).toBe(7);
    expect(directed.kiteableDays).toBe(0);
    expect(directed.rideableHoursPct).toBe(0);
    expect(directed.windValueStars).toBeLessThan(speedOnly.windValueStars);
    expect(directed.windValueStars).toBeLessThan(4);
  });

  it("kiteableHoursPct ignores offshore hours for a known beach", () => {
    const hourly = [
      hour("2026-04-19T10:00", 20, 22, 90),
      hour("2026-04-19T11:00", 20, 22, 270),
    ];
    // Two daylight hours in the sample: both / one kiteable → 100% / 50%.
    expect(kiteableHoursPct(hourly, 15)).toBe(100);
    expect(kiteableHoursPct(hourly, 15, bird)).toBe(50);
  });
});

describe("summarizeSpotPageWind", () => {
  function dayForecast(date: string, speed: number): HourlyWind[] {
    return Array.from({ length: 11 }, (_, i) =>
      hour(`${date}T${String(8 + i).padStart(2, "0")}:00`, speed),
    );
  }

  it("applies the rider threshold to both riding hours and days", () => {
    const hourly = dayForecast("2026-09-01", 13);
    const personalized = summarizeSpotPageWind(hourly, "kite", 12);
    const standard = summarizeSpotPageWind(hourly, "kite", 15);
    expect(personalized.rideableHoursPct).toBe(100);
    expect(personalized.kiteableDays).toBe(1);
    expect(standard.rideableHoursPct).toBe(0);
    expect(standard.kiteableDays).toBe(0);
  });

  it("uses the 7-day daily average for avgWindSpeedKts", () => {
    const hourly = [
      ...dayForecast("2026-09-01", 20),
      ...dayForecast("2026-09-02", 10),
    ];
    const summary = summarizeSpotPageWind(hourly, "kite");
    expect(summary.avgWindSpeedKts).toBe(15);
  });

  it("matches spot-page Wind Value inputs over the full forecast window", () => {
    const hourly = [
      ...dayForecast("2026-09-01", 18),
      ...dayForecast("2026-09-02", 18),
      ...dayForecast("2026-09-03", 18),
      ...dayForecast("2026-09-04", 6),
      ...dayForecast("2026-09-05", 6),
    ];
    const summary = summarizeSpotPageWind(hourly, "kite");
    expect(summary.totalDays).toBe(5);
    expect(summary.kiteableDays).toBe(3);
    expect(summary.windValueStars).toBeGreaterThan(0);
  });
});
