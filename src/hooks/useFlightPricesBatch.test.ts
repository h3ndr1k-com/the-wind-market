import { describe, it, expect } from "vitest";
import {
  routeKey,
  shouldPersistSpaPrice,
  classifyFareOutcome,
  splitLiveFallbacks,
} from "./useFlightPricesBatch";
import type { FlightPrice } from "@/types";

describe("routeKey", () => {
  const base = { origin: "yul", destination: "cun", depart: "2026-05-01" };

  it("distinguishes routes that differ only by returnDate", () => {
    expect(routeKey({ ...base, returnDate: "2026-05-08" })).not.toBe(
      routeKey({ ...base, returnDate: "2026-05-15" }),
    );
  });

  it("distinguishes routes that differ only by adults", () => {
    expect(routeKey({ ...base, adults: 1 })).not.toBe(routeKey({ ...base, adults: 2 }));
  });

  it("is case-insensitive on origin/destination", () => {
    expect(routeKey(base)).toBe(
      routeKey({ origin: "YUL", destination: "CUN", depart: "2026-05-01" }),
    );
  });

  it("treats an absent return/adults as the default (no surprise collision)", () => {
    expect(routeKey(base)).toBe(routeKey({ ...base, returnDate: "", adults: 1 }));
  });
});

describe("shouldPersistSpaPrice", () => {
  it("does not let a transient null poison SPA navigation", () => {
    expect(shouldPersistSpaPrice(null, false)).toBe(false);
  });

  it("keeps a final no-inventory null so back-navigation skips the live cascade", () => {
    expect(shouldPersistSpaPrice(null, true)).toBe(true);
  });

  it("keeps successful quotes warm for SPA navigation", () => {
    const price: FlightPrice = {
      amount: "1201.90",
      currency: "USD",
      isRoundTrip: true,
      deepLinkUrl: "",
      flightOfferId: "offer_test",
      lastTicketingDate: null,
    };
    expect(shouldPersistSpaPrice(price, false)).toBe(true);
  });
});

describe("classifyFareOutcome", () => {
  const call = (o: Parameters<typeof classifyFareOutcome>[0]) => classifyFareOutcome(o);

  it("treats a real fare as final and cacheable", () => {
    expect(call({ ok: true, status: 200, hasPrice: true })).toEqual({
      retryable: false, cacheable: true, pendingRetry: false,
    });
  });

  it("caches a genuine no-fare result", () => {
    for (const reason of ["no_results", "too_far_out", "no_source"]) {
      expect(call({ ok: true, status: 200, hasPrice: false, reason })).toEqual({
        retryable: false, cacheable: true, pendingRetry: false,
      });
    }
  });

  it("retries a throttle without caching it, and marks it pending", () => {
    expect(call({ ok: false, status: 429, hasPrice: false })).toEqual({
      retryable: true, cacheable: false, pendingRetry: true,
    });
    expect(call({ ok: true, status: 200, hasPrice: false, reason: "rate_limited" })).toEqual({
      retryable: true, cacheable: false, pendingRetry: true,
    });
  });

  it("never leaves a retry-exhausted route pending — that deadlocked the reveal", () => {
    expect(call({ ok: false, status: 503, hasPrice: false, isRetry: true }).pendingRetry).toBe(false);
    expect(call({ ok: false, status: 429, hasPrice: false, isRetry: true }).pendingRetry).toBe(false);
  });

  it("neither caches nor retries an unexpected status or unknown reason", () => {
    for (const status of [400, 401, 403, 408]) {
      expect(call({ ok: false, status, hasPrice: false })).toEqual({
        retryable: false, cacheable: false, pendingRetry: false,
      });
    }
    expect(call({ ok: true, status: 200, hasPrice: false, reason: "something_new" })).toEqual({
      retryable: false, cacheable: false, pendingRetry: false,
    });
  });

  it("treats every 5xx as transient", () => {
    for (const status of [500, 502, 503, 504]) {
      expect(call({ ok: false, status, hasPrice: false }).retryable).toBe(true);
      expect(call({ ok: false, status, hasPrice: false }).cacheable).toBe(false);
    }
  });
});

describe("splitLiveFallbacks", () => {
  it("spends a bounded live budget on the highest-priority batch misses", () => {
    const routes = [
      { destination: "LOW", livePriority: 9 },
      { destination: "BEST", livePriority: 0 },
      { destination: "MID", livePriority: 4 },
    ];
    const split = splitLiveFallbacks(routes, 2);
    expect(split.live.map((r) => r.destination)).toEqual(["BEST", "MID"]);
    expect(split.deferred.map((r) => r.destination)).toEqual(["LOW"]);
  });

  it("does not mutate the caller's route order", () => {
    const routes = [{ livePriority: 2 }, { livePriority: 1 }];
    splitLiveFallbacks(routes, 1);
    expect(routes.map((r) => r.livePriority)).toEqual([2, 1]);
  });
});
