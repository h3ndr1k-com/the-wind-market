import { describe, it, expect } from "vitest";
import { KiteSpot } from "@/types";
import { aggregateByCountry } from "./climatology-countries";

function spot(partial: Partial<KiteSpot> & Pick<KiteSpot, "id" | "country">): KiteSpot {
  return {
    locationSlug: partial.id,
    name: partial.name ?? partial.id,
    lat: 0,
    lon: 0,
    conditions: ["flat"],
    skillLevels: ["intermediate"],
    bestMonths: partial.bestMonths ?? [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12],
    nearestAirport: "AAA",
    ...partial,
  };
}

describe("aggregateByCountry", () => {
  it("surfaces a country via kiteableHours when meanWindKtsByMonth is missing", () => {
    const wellington = spot({
      id: "wellington",
      name: "Wellington",
      country: "New Zealand",
      // All months kiteable (≥2h), no mean wind enrichment.
      kiteableHoursByMonth: [3.1, 3.4, 2.6, 2.7, 2.5, 2.2, 2.7, 2.9, 4.0, 3.8, 4.1, 3.3],
    });

    const january = aggregateByCountry([wellington], 1);
    expect(january).toHaveLength(1);
    expect(january[0].country).toBe("New Zealand");
    expect(january[0].metric).toBe("kiteableHours");
    expect(january[0].scoreForMonth).toBeCloseTo(3.1);
    expect(january[0].topSpotNames).toEqual(["Wellington"]);
  });

  it("prefers mean wind among kiteable spots over hours-only peers", () => {
    const spots = [
      spot({
        id: "perth",
        name: "Perth",
        country: "Australia",
        kiteableHoursByMonth: [2.8, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 2.5],
        // no meanWind
      }),
      spot({
        id: "byron",
        name: "Byron",
        country: "Australia",
        // Has mean wind but not kiteable this month
        meanWindKtsByMonth: [12, 12, 12, 12, 12, 12, 12, 12, 12, 12, 12, 12],
        kiteableHoursByMonth: [0.3, 0.3, 0.3, 0.3, 0.3, 0.3, 0.3, 0.3, 0.3, 0.3, 0.3, 0.3],
      }),
    ];

    const january = aggregateByCountry(spots, 1);
    expect(january).toHaveLength(1);
    // Perth is kiteable; Byron is not — fall back to hours from Perth, do not
    // pull Byron's non-kiteable mean wind into the country chip.
    expect(january[0].metric).toBe("kiteableHours");
    expect(january[0].scoreForMonth).toBeCloseTo(2.8);
    expect(january[0].topSpotNames).toEqual(["Perth"]);
  });

  it("ranks by mean wind when a kiteable spot carries meanWindKtsByMonth", () => {
    const cocos = spot({
      id: "cocos",
      name: "Cocos",
      country: "Cocos (Keeling) Islands",
      meanWindKtsByMonth: [14, 15, 16, 17, 18, 19, 18, 17, 16, 15, 14, 13],
      kiteableHoursByMonth: [6, 7, 8, 8, 8, 8, 8, 8, 8, 7, 6, 5],
    });

    const july = aggregateByCountry([cocos], 7);
    expect(july).toHaveLength(1);
    expect(july[0].metric).toBe("meanWindKts");
    expect(july[0].scoreForMonth).toBeCloseTo(18);
  });

  it("skips countries with no kiteable spot for the month", () => {
    const weak = spot({
      id: "weak",
      country: "Australia",
      kiteableHoursByMonth: [0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5],
      meanWindKtsByMonth: [10, 10, 10, 10, 10, 10, 10, 10, 10, 10, 10, 10],
    });
    expect(aggregateByCountry([weak], 3)).toHaveLength(0);
  });

  it("ranks countries by kiteable hours even when chips show mean wind", () => {
    const cocos = spot({
      id: "cocos",
      name: "Cocos",
      country: "Cocos (Keeling) Islands",
      meanWindKtsByMonth: Array(12).fill(20),
      kiteableHoursByMonth: Array(12).fill(8),
    });
    const nz = spot({
      id: "wellington",
      name: "Wellington",
      country: "New Zealand",
      kiteableHoursByMonth: Array(12).fill(3.5),
    });

    const ranked = aggregateByCountry([nz, cocos], 7);
    expect(ranked.map((e) => e.country)).toEqual([
      "Cocos (Keeling) Islands",
      "New Zealand",
    ]);
    expect(ranked[0].metric).toBe("meanWindKts");
    expect(ranked[1].metric).toBe("kiteableHours");
  });
});
