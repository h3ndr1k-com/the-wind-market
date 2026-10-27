import { describe, expect, it } from "vitest";
import {
  assessSelectedFare,
  FARE_BASIS,
  fareOutlierReason,
  isUsableCachedFare,
  selectCheapestFare,
  type FareCandidate,
} from "./fare-selection";
import { estimateRouteFareUsd } from "./price-estimate";
import { OVERPRICING_FIXTURES, YUL_ROUTE } from "./__fixtures__/yul-overpricing";
import type { FlightPrice } from "@/types";

function candidate(
  source: FareCandidate["source"],
  totalUsd: number,
  stops: number | null,
): FareCandidate {
  return {
    source,
    totalUsd,
    stops,
    price: {
      amount: totalUsd.toFixed(2),
      currency: "USD",
      isRoundTrip: true,
      deepLinkUrl: "",
      flightOfferId: "",
      lastTicketingDate: null,
    },
  };
}

describe("selectCheapestFare", () => {
  it("picks the cheapest fare regardless of stop count", () => {
    const picked = selectCheapestFare([
      candidate("duffel", 2510.58, 1),
      candidate("travelpayouts", 1670, 3),
    ]);
    expect(picked?.source).toBe("travelpayouts");
    expect(picked?.stops).toBe(3);
  });

  it("breaks exact ties toward fewer stops", () => {
    const picked = selectCheapestFare([
      candidate("travelpayouts", 900, 2),
      candidate("duffel", 900, 0),
    ]);
    expect(picked?.source).toBe("duffel");
  });

  it("ignores non-positive or non-finite totals", () => {
    expect(
      selectCheapestFare([candidate("duffel", 0, 0), candidate("travelpayouts", NaN, 1)]),
    ).toBeNull();
  });
});

describe("fareOutlierReason", () => {
  it.each(OVERPRICING_FIXTURES)(
    "$label: Duffel pick vs market month fare",
    ({ duffel, tpMonthUsd }) => {
      const total = parseFloat(duffel.amount);
      const reason = fareOutlierReason({
        totalUsd: total,
        isSplit: duffel.isSplit,
        baselineUsd: null,
        marketUsd: tpMonthUsd,
      });
      // XRY and PMY are two one-ways summed (~3-4x market); SID's round trip
      // is under 2x the month's cheapest, so it is not an outlier: the cheaper
      // any-stops candidate fixes it, not the guard.
      expect(reason).toBe(duffel.isSplit ? "above_market" : null);
    },
  );

  it("flags summed one-way fares far above the route model without a market fare", () => {
    for (const f of OVERPRICING_FIXTURES.filter((x) => x.duffel.isSplit)) {
      const baselineUsd = estimateRouteFareUsd(YUL_ROUTE.origin, f.destination);
      expect(baselineUsd).not.toBeNull();
      expect(
        fareOutlierReason({
          totalUsd: parseFloat(f.duffel.amount),
          isSplit: true,
          baselineUsd,
        }),
      ).toBe("above_baseline");
    }
  });

  it("keeps a normal round trip within range of the model", () => {
    expect(fareOutlierReason({ totalUsd: 1500, baselineUsd: 1390 })).toBeNull();
  });

  it("market reference takes precedence over the model", () => {
    // Remote route the model underprices, but the market agrees it is pricey.
    expect(fareOutlierReason({ totalUsd: 3000, baselineUsd: 900, marketUsd: 2600 })).toBeNull();
  });
});

describe("assessSelectedFare", () => {
  it("a second provider within 25% corroborates an expensive fare", () => {
    const chosen = candidate("duffel", 3000, 1);
    const all = [chosen, candidate("travelpayouts", 3300, 2)];
    expect(assessSelectedFare(chosen, all, { baselineUsd: 900, marketUsd: null })).toBeNull();
  });

  it("same-provider candidates do not corroborate each other", () => {
    const chosen = candidate("duffel_split", 4733.79, 2);
    const all = [chosen, candidate("duffel", 4800, 2)];
    expect(assessSelectedFare(chosen, all, { baselineUsd: 1390, marketUsd: null })).toBe(
      "above_baseline",
    );
  });
});

describe("isUsableCachedFare", () => {
  const row = (amount: string, extra: Partial<FlightPrice> = {}): FlightPrice => ({
    amount,
    currency: "USD",
    isRoundTrip: true,
    deepLinkUrl: "",
    flightOfferId: "",
    lastTicketingDate: null,
    ...extra,
  });

  it("drops legacy summed one-way rows like the Tarifa and Puerto Madryn cards", () => {
    for (const f of OVERPRICING_FIXTURES.filter((x) => x.duffel.isSplit)) {
      const baselineUsd = estimateRouteFareUsd(YUL_ROUTE.origin, f.destination);
      expect(isUsableCachedFare(f.duffel, { baselineUsd })).toBe(false);
    }
  });

  it("keeps an in-range legacy row until the quote path re-prices it", () => {
    const sid = OVERPRICING_FIXTURES.find((f) => f.destination === "SID")!;
    expect(
      isUsableCachedFare(sid.duffel, { baselineUsd: estimateRouteFareUsd("YUL", "SID") }),
    ).toBe(true);
  });

  it("trusts rows written by the current selector", () => {
    expect(
      isUsableCachedFare(row("4733.79", { isSplit: true, fareBasis: FARE_BASIS }), {
        baselineUsd: 1390,
      }),
    ).toBe(true);
  });

  it("never shows mock or unparseable rows", () => {
    expect(isUsableCachedFare(row("500", { isMock: true }), { baselineUsd: 1000 })).toBe(false);
    expect(isUsableCachedFare(row("n/a"), { baselineUsd: 1000 })).toBe(false);
  });
});
