import { describe, it, expect } from "vitest";
import {
  routeKey,
  shouldPersistSpaPrice,
  splitLiveFallbacks,
  prioritizeCacheMissesForRefresh,
  isRetryableLiveResult,
  isThrottledLiveResult,
  planThrottledRevisit,
  LIVE_RETRY_DELAY_MS,
  MAX_THROTTLED_REVISITS,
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
  it("does not let an unavailable or transient null poison SPA navigation", () => {
    expect(shouldPersistSpaPrice(null)).toBe(false);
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
    expect(shouldPersistSpaPrice(price)).toBe(true);
  });
});

describe("splitLiveFallbacks", () => {
  it("admits only routes below the stable priority cursor", () => {
    const routes = [
      { destination: "NEXT", livePriority: 13 },
      { destination: "TEN", livePriority: 10 },
      { destination: "TWELVE", livePriority: 12 },
      { destination: "BEST", livePriority: 0 },
    ];
    const split = splitLiveFallbacks(routes, 13);
    expect(split.live.map((r) => r.destination)).toEqual(["BEST", "TEN", "TWELVE"]);
    expect(split.deferred.map((r) => r.destination)).toEqual(["NEXT"]);
  });

  it("a cursor increase from ten to thirteen releases only three new routes", () => {
    const remaining = [10, 11, 12, 13].map((livePriority) => ({ livePriority }));
    const split = splitLiveFallbacks(remaining, 13);
    expect(split.live.map((r) => r.livePriority)).toEqual([10, 11, 12]);
    expect(split.deferred.map((r) => r.livePriority)).toEqual([13]);
  });

  it("does not mutate the caller's route order", () => {
    const routes = [{ livePriority: 2 }, { livePriority: 1 }];
    splitLiveFallbacks(routes, 1);
    expect(routes.map((r) => r.livePriority)).toEqual([2, 1]);
  });
});

describe("prioritizeCacheMissesForRefresh", () => {
  it("queues cache misses ahead of hits, then by livePriority", () => {
    const routes = [
      { id: "hit-early", livePriority: 0 },
      { id: "miss-late", livePriority: 2 },
      { id: "miss-early", livePriority: 1 },
      { id: "hit-late", livePriority: 3 },
    ];
    const cached = new Set(["hit-early", "hit-late"]);
    const ordered = prioritizeCacheMissesForRefresh(routes, (r) =>
      cached.has(r.id),
    );
    expect(ordered.map((r) => r.id)).toEqual([
      "miss-early",
      "miss-late",
      "hit-early",
      "hit-late",
    ]);
  });
});

describe("live result retry vs busy label", () => {
  it("retries api_error once but never labels it busy", () => {
    expect(isRetryableLiveResult("api_error")).toBe(true);
    expect(isThrottledLiveResult("api_error")).toBe(false);
  });

  it("labels only real throttling as busy", () => {
    expect(isThrottledLiveResult("rate_limited")).toBe(true);
    expect(isThrottledLiveResult("http_429")).toBe(true);
    expect(isThrottledLiveResult("http_503")).toBe(false);
    expect(isThrottledLiveResult("no_results")).toBe(false);
  });
});

describe("planThrottledRevisit", () => {
  const wanted = new Set(["a", "b", "c"]);
  const t0 = 1_000_000;
  const entry = (revisits = 0, keys = ["b"]) => ({ at: t0, keys: new Set(keys), revisits });

  it("runs a normal pass when the search ended clean", () => {
    expect(planThrottledRevisit(undefined, t0, wanted)).toEqual({ kind: "fresh" });
  });

  it("settles with the busy label inside the rate-limit window (no fetch)", () => {
    expect(planThrottledRevisit(entry(), t0 + LIVE_RETRY_DELAY_MS - 1, wanted)).toEqual({
      kind: "cooldown",
      keys: ["b"],
    });
  });

  it("re-quotes only the throttled keys once the window has passed", () => {
    expect(planThrottledRevisit(entry(), t0 + LIVE_RETRY_DELAY_MS, wanted)).toEqual({
      kind: "retry",
      keys: ["b"],
    });
  });

  it("stops re-quoting after the revisit budget is spent", () => {
    expect(
      planThrottledRevisit(entry(MAX_THROTTLED_REVISITS), t0 + LIVE_RETRY_DELAY_MS, wanted),
    ).toEqual({ kind: "exhausted" });
  });

  it("does not promise a re-quote inside the window once the budget is spent", () => {
    expect(
      planThrottledRevisit(entry(MAX_THROTTLED_REVISITS), t0 + LIVE_RETRY_DELAY_MS - 1, wanted),
    ).toEqual({ kind: "exhausted" });
  });

  it("ignores throttled keys no longer requested", () => {
    expect(
      planThrottledRevisit(entry(0, ["z"]), t0 + LIVE_RETRY_DELAY_MS, wanted),
    ).toEqual({ kind: "exhausted" });
  });
});
