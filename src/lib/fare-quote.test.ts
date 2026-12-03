import { describe, expect, it, vi } from "vitest";
import { quoteCheapestFare, type FareQuoteDeps, type FareRoute } from "./fare-quote";
import { FARE_BASIS } from "./fare-selection";
import { estimateRouteFareUsd } from "./price-estimate";
import { OVERPRICING_FIXTURES, YUL_ROUTE } from "./__fixtures__/yul-overpricing";
import type { FlightPrice } from "@/types";
import type { TpCurrent } from "./travelpayouts";

type DuffelOutcome =
  | { price: FlightPrice | null; reason?: string }
  | { throws: string };

function deps(opts: {
  duffel: DuffelOutcome;
  tpExact?: TpCurrent | null;
  tpMonthUsd?: number | null;
  baselineUsd?: number | null;
  typicalUsd?: number | null;
}): FareQuoteDeps & { duffelCalls: unknown[][] } {
  const duffelCalls: unknown[][] = [];
  return {
    duffelCalls,
    duffel: vi.fn(async (...args: unknown[]) => {
      duffelCalls.push(args);
      if ("throws" in opts.duffel) throw new Error(opts.duffel.throws);
      return {
        price: opts.duffel.price,
        reason: opts.duffel.reason,
        cachedAt: "2026-10-27T18:00:00.000Z",
        stale: false,
      };
    }) as unknown as FareQuoteDeps["duffel"],
    tpExact: opts.tpExact === undefined ? null : async () => opts.tpExact ?? null,
    routeTypical: async (o, d, _amountUsd, routeOpts) => ({
      median90d:
        opts.typicalUsd ??
        opts.tpMonthUsd ??
        opts.baselineUsd ??
        estimateRouteFareUsd(o, d, { oneWay: !routeOpts.isRoundTrip }),
      sampleCount: 0,
      isDeal: false,
      discountPct: 0,
      typicalSource: "baseline",
    }),
  };
}

function route(destination: string, extra: Partial<FareRoute> = {}): FareRoute {
  return { ...YUL_ROUTE, destination, ...extra };
}

describe("quoteCheapestFare: YUL regression fixtures", () => {
  it.each(OVERPRICING_FIXTURES)(
    "$label: card and Check flight both pick the cheapest any-stops fare",
    async (f) => {
      const d = deps({ duffel: { price: f.duffel }, tpExact: f.tpExact, tpMonthUsd: f.tpMonthUsd });
      const card = await quoteCheapestFare(route(f.destination), { fast: true }, d);
      const check = await quoteCheapestFare(
        route(f.destination),
        { fast: true, forceLive: true },
        d,
      );
      expect(card.price?.amount).toBe(f.expectedUsd.toFixed(2));
      expect(check.price?.amount).toBe(card.price?.amount);
      expect(card.price?.currency).toBe("USD");
      expect(card.price?.fareBasis).toBe(FARE_BASIS);
      expect(card.price?.fareSource).toBe("travelpayouts");
      expect(card.price?.outboundStops).toBe(f.tpExact.numConnections);
      // Duffel is always asked in canonical USD for the same party size.
      expect(d.duffelCalls[0]?.slice(4, 6)).toEqual([1, "USD"]);
    },
  );

  it.each(OVERPRICING_FIXTURES.filter((f) => f.duffel.isSplit))(
    "$label: summed one-ways are rejected when no any-stops fare exists",
    async (f) => {
      const viaMarket = await quoteCheapestFare(
        route(f.destination),
        {},
        deps({ duffel: { price: f.duffel }, tpExact: null, tpMonthUsd: f.tpMonthUsd }),
      );
      expect(viaMarket.price).toBeNull();
      expect(viaMarket.reason).toBe("unreliable_quote");
      expect(viaMarket.outlier?.reason).toBe("above_route_typical");
      expect(viaMarket.estimateUsd).toBe(f.tpMonthUsd);

      const viaModel = await quoteCheapestFare(
        route(f.destination),
        {},
        deps({ duffel: { price: f.duffel } }),
      );
      expect(viaModel.reason).toBe("unreliable_quote");
      expect(viaModel.outlier?.reason).toBe("above_route_typical");
    },
  );

  it("Cape Verde without any-stops data keeps the in-range Duffel round trip", async () => {
    const sid = OVERPRICING_FIXTURES.find((f) => f.destination === "SID")!;
    const quote = await quoteCheapestFare(
      route("SID"),
      {},
      deps({ duffel: { price: sid.duffel }, tpExact: null, tpMonthUsd: sid.tpMonthUsd }),
    );
    expect(quote.price?.amount).toBe("2510.58");
    expect(quote.price?.fareSource).toBe("duffel");
  });
});

describe("quoteCheapestFare: selection rules", () => {
  const duffelRt = (amount: string, stops = 1): FlightPrice => ({
    amount,
    currency: "USD",
    isRoundTrip: true,
    deepLinkUrl: "",
    flightOfferId: "off_1",
    lastTicketingDate: null,
    outboundStops: stops,
    returnStops: stops,
  });

  it("prefers a cheaper Duffel fare over Travelpayouts", async () => {
    const q = await quoteCheapestFare(
      route("XRY"),
      {},
      deps({ duffel: { price: duffelRt("980.00") }, tpExact: { value: 1100, currency: "USD", numConnections: 1, ticketLink: "" } }),
    );
    expect(q.price?.amount).toBe("980.00");
    expect(q.price?.fareSource).toBe("duffel");
  });

  it("compares on the same party basis (Travelpayouts is per seat)", async () => {
    const q = await quoteCheapestFare(
      route("XRY", { adults: 2 }),
      {},
      deps({
        duffel: { price: duffelRt("1500.00") },
        tpExact: { value: 700, currency: "USD", numConnections: 2, ticketLink: "" },
      }),
    );
    expect(q.price?.amount).toBe("1400.00");
    expect(q.price?.fareSource).toBe("travelpayouts");
  });

  it("respects an explicit stops cap for any-stops candidates", async () => {
    const q = await quoteCheapestFare(
      route("PMY", { maxStops: 1 }),
      {},
      deps({
        duffel: { price: duffelRt("2100.00", 1) },
        tpExact: { value: 1670, currency: "USD", numConnections: 3, ticketLink: "" },
      }),
    );
    expect(q.price?.amount).toBe("2100.00");
  });

  it("corroborated expensive fares are shown, not rejected", async () => {
    const q = await quoteCheapestFare(
      route("XRY"),
      {},
      deps({
        duffel: { price: duffelRt("3600.00") },
        tpExact: { value: 3900, currency: "USD", numConnections: 1, ticketLink: "" },
        tpMonthUsd: 1000,
      }),
    );
    expect(q.price?.amount).toBe("3600.00");
  });

  it("hides a single-provider fare above 2x the route typical (H)", async () => {
    const shown = await quoteCheapestFare(
      route("XRY"),
      {},
      deps({ duffel: { price: duffelRt("2000.00") }, typicalUsd: 1000 }),
    );
    expect(shown.price?.amount).toBe("2000.00");
    expect(shown.price?.fareCorroborated).toBe(false);
    expect(shown.price?.median90d).toBe(1000);

    const hidden = await quoteCheapestFare(
      route("XRY"),
      {},
      deps({ duffel: { price: duffelRt("2000.01") }, typicalUsd: 1000 }),
    );
    expect(hidden.price).toBeNull();
    expect(hidden.reason).toBe("unreliable_quote");
    expect(hidden.outlier).toEqual({
      reason: "above_route_typical",
      rejectedUsd: 2000.01,
      referenceUsd: 1000,
    });
  });

  it("scales the per-seat route typical to the party size", async () => {
    const q = await quoteCheapestFare(
      route("XRY", { adults: 2 }),
      {},
      deps({ duffel: { price: duffelRt("3000.00") }, typicalUsd: 1000 }),
    );
    expect(q.price?.amount).toBe("3000.00");
  });

  it("no provider fare means no_results (the deals card is hidden)", async () => {
    const q = await quoteCheapestFare(
      route("NQY"),
      {},
      deps({ duffel: { price: null, reason: "no_results" }, tpExact: null }),
    );
    expect(q.price).toBeNull();
    expect(q.reason).toBe("no_results");
  });

  it("transient Duffel misses are not reported as no flight", async () => {
    const q = await quoteCheapestFare(
      route("NQY"),
      {},
      deps({ duffel: { price: null, reason: "rate_limited" }, tpExact: null }),
    );
    expect(q.reason).toBe("rate_limited");
  });

  it("falls back to Travelpayouts when Duffel errors, and rethrows without it", async () => {
    const withTp = await quoteCheapestFare(
      route("XRY"),
      {},
      deps({
        duffel: { throws: "flight_api_unavailable" },
        tpExact: { value: 1215, currency: "USD", numConnections: 2, ticketLink: "" },
      }),
    );
    expect(withTp.price?.amount).toBe("1215.00");
    await expect(
      quoteCheapestFare(route("XRY"), {}, deps({ duffel: { throws: "flight_api_unavailable" } })),
    ).rejects.toThrow("flight_api_unavailable");
  });

  it("passes the booking horizon through", async () => {
    const q = await quoteCheapestFare(
      route("XRY"),
      {},
      deps({ duffel: { price: null, reason: "too_far_out" }, tpExact: { value: 900, currency: "USD", numConnections: 1, ticketLink: "" } }),
    );
    expect(q.reason).toBe("too_far_out");
    expect(q.price).toBeNull();
  });

  it("returns mock fares untouched in zero-config dev", async () => {
    const mock = { ...duffelRt("612.00"), isMock: true };
    const q = await quoteCheapestFare(
      route("XRY"),
      {},
      deps({ duffel: { price: mock, reason: "mock" } }),
    );
    expect(q.price?.isMock).toBe(true);
    expect(q.reason).toBe("mock");
  });
});
