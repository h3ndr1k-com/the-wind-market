import { describe, it, expect } from "vitest";
import {
  cacheKeyHasPassengerCount,
  cacheKeysCompatible,
  cacheRouteKey,
  clientRouteKey,
  l1RouteKey,
} from "./route-key";

// These pin the exact byte formats. The L2 cache key format is load-bearing
// beyond this process: Supabase flight_price_cache rows are keyed by it, so a
// format change silently orphans every warmed row.
describe("cacheRouteKey (L2 row key)", () => {
  const base = { origin: "dub", destination: "fue", depart: "2026-08-08" };

  it("round trip, uncapped, 1 adult (versioned passenger segment)", () => {
    expect(cacheRouteKey({ ...base, returnDate: "2026-08-15" })).toBe(
      "DUB|FUE|2026-08-08|2026-08-15|P1",
    );
  });

  it("one-way marks OW and still versions passengers", () => {
    expect(cacheRouteKey(base)).toBe("DUB|FUE|2026-08-08|OW|P1");
  });

  it("stops tiers sit after the passenger segment", () => {
    expect(cacheRouteKey({ ...base, maxStops: 0 })).toBe("DUB|FUE|2026-08-08|OW|P1|NS");
    expect(cacheRouteKey({ ...base, maxStops: 1 })).toBe("DUB|FUE|2026-08-08|OW|P1|CAP1");
    expect(cacheRouteKey({ ...base, maxStops: 2 })).toBe("DUB|FUE|2026-08-08|OW|P1|CAP2");
    expect(cacheRouteKey({ ...base, maxStops: null })).toBe("DUB|FUE|2026-08-08|OW|P1");
  });

  it("ignores currency but includes adults", () => {
    expect(cacheRouteKey({ ...base, currency: "EUR", adults: 2 })).toBe(
      "DUB|FUE|2026-08-08|OW|P2",
    );
    expect(cacheRouteKey({ ...base, adults: 2 })).not.toBe(cacheRouteKey(base));
  });

  it("does not treat legacy unversioned 1-adult keys as compatible with 2 adults", () => {
    const legacy = "DUB|FUE|2026-08-08|OW";
    expect(cacheKeyHasPassengerCount(legacy)).toBe(false);
    expect(cacheKeysCompatible(legacy, { ...base, adults: 1 })).toBe(false);
    expect(cacheKeysCompatible(legacy, { ...base, adults: 2 })).toBe(false);
    expect(
      cacheKeysCompatible("DUB|FUE|2026-08-08|OW|P1", { ...base, adults: 2 }),
    ).toBe(false);
    expect(
      cacheKeysCompatible("DUB|FUE|2026-08-08|OW|P2", { ...base, adults: 2 }),
    ).toBe(true);
  });
});

describe("clientRouteKey (result-map key)", () => {
  const base = { origin: "yul", destination: "cun", depart: "2026-05-01" };

  it("matches the historical useFlightPricesBatch format", () => {
    expect(clientRouteKey(base)).toBe("YUL:CUN:2026-05-01::1:");
    expect(
      clientRouteKey({ ...base, returnDate: "2026-05-08", adults: 2, currency: "eur" }),
    ).toBe("YUL:CUN:2026-05-01:2026-05-08:2:EUR");
    expect(clientRouteKey({ ...base, maxStops: 0 })).toBe("YUL:CUN:2026-05-01::1::NS");
    expect(clientRouteKey({ ...base, maxStops: 2 })).toBe("YUL:CUN:2026-05-01::1::CAP2");
  });
});

describe("l1RouteKey (in-memory request-shape key)", () => {
  it("matches the historical flight-api format", () => {
    expect(l1RouteKey("dub", "fue", "2026-08-08", "2026-08-15", 1, "usd")).toBe(
      "DUB|FUE|2026-08-08|2026-08-15|1|USD",
    );
    expect(l1RouteKey("dub", "fue", "2026-08-08", undefined, 2, "eur", 0)).toBe(
      "DUB|FUE|2026-08-08|OW|2|EUR|NS",
    );
  });
});
