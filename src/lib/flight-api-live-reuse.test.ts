import { afterEach, describe, expect, it, vi } from "vitest";
import { LIVE_QUOTE_REUSE_TTL_MS } from "./live-quote-reuse";

const budget = vi.fn<(provider: string) => Promise<boolean>>().mockResolvedValue(true);
vi.mock("@/lib/provider-budget", () => ({
  consumeProviderCall: (...args: [string]) => budget(...args),
}));

describe("live=1 L1 reuse + api_error negative-cache TTL", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    vi.resetModules();
    budget.mockClear();
  });

  it("reuses a positive L1 Duffel quote younger than 15 min on forceLive", async () => {
    vi.stubEnv("DUFFEL_ACCESS_TOKEN", "duffel_live_test_fixture");
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);

    const { fetchCheapestPrice, __setL1CacheForTests } = await import("./flight-api");
    const { l1RouteKey } = await import("./route-key");
    const depart = new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10);
    const key = l1RouteKey("YUL", "GDN", depart, undefined, 1, "USD", undefined);
    const price = {
      amount: "1510.00",
      currency: "USD",
      isRoundTrip: false,
      deepLinkUrl: "https://example.com",
      flightOfferId: "off_live",
      lastTicketingDate: null,
    };
    __setL1CacheForTests([
      [key, { result: price, fetchedAt: Date.now() - 2 * 60 * 1000 }],
    ]);

    const result = await fetchCheapestPrice(
      "YUL",
      "GDN",
      depart,
      undefined,
      1,
      "USD",
      null,
      { forceLive: true },
    );

    expect(result.price?.amount).toBe("1510.00");
    expect(fetch).not.toHaveBeenCalled();
    expect(budget).not.toHaveBeenCalled();
  });

  it("does not reuse an L1 quote older than the live reuse TTL on forceLive", async () => {
    vi.stubEnv("DUFFEL_ACCESS_TOKEN", "duffel_live_test_fixture");
    // Budget closed so we never reach Duffel — proves forceLive skipped stale L1
    // and then failed at the spend gate rather than serving the stale quote.
    budget.mockResolvedValueOnce(false);
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);

    const { fetchCheapestPrice, __setL1CacheForTests } = await import("./flight-api");
    const { l1RouteKey } = await import("./route-key");
    const depart = new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10);
    const key = l1RouteKey("YUL", "GDN", depart, undefined, 1, "USD", undefined);
    const price = {
      amount: "1510.00",
      currency: "USD",
      isRoundTrip: false,
      deepLinkUrl: "https://example.com",
      flightOfferId: "off_stale",
      lastTicketingDate: null,
    };
    __setL1CacheForTests([
      [
        key,
        {
          result: price,
          fetchedAt: Date.now() - LIVE_QUOTE_REUSE_TTL_MS - 1000,
        },
      ],
    ]);

    await expect(
      fetchCheapestPrice("YUL", "GDN", depart, undefined, 1, "USD", null, {
        forceLive: true,
      }),
    ).rejects.toThrow("flight_api_unavailable");
    expect(fetch).not.toHaveBeenCalled();
  });

  it("uses a ~60s negative-cache TTL for api_error", async () => {
    const { negativeCacheTtlMs, FLIGHT_CACHE_ERROR_TTL_MS } = await import("./flight-api");
    expect(FLIGHT_CACHE_ERROR_TTL_MS).toBe(60 * 1000);
    expect(negativeCacheTtlMs("api_error", "2026-11-01")).toBe(60 * 1000);
    expect(negativeCacheTtlMs("api_error", "2026-11-01")).toBeLessThan(5 * 60 * 1000);
  });
});

describe("Duffel 429 retry with jittered backoff", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    vi.resetModules();
    budget.mockClear();
    budget.mockResolvedValue(true);
  });

  it("retries once after a 429 before succeeding", async () => {
    vi.stubEnv("DUFFEL_ACCESS_TOKEN", "duffel_live_test_fixture");
    const offer = {
      id: "off_1",
      total_amount: "900.00",
      total_currency: "USD",
      expires_at: null,
      owner: { name: "Test Air", iata_code: "TA" },
      slices: [
        {
          duration: "PT5H",
          segments: [
            {
              departing_at: "2026-11-01T10:00:00Z",
              arriving_at: "2026-11-01T15:00:00Z",
              marketing_carrier: { name: "Test Air", iata_code: "TA" },
            },
          ],
        },
      ],
    };
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(
        new Response("rate limited", {
          status: 429,
          headers: { "retry-after": "0" },
        }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ data: { offers: [offer] } }), {
          status: 200,
          headers: { "content-type": "application/json" },
        }),
      );
    vi.stubGlobal("fetch", fetch);

    const { fetchCheapestPrice, __setL1CacheForTests } = await import("./flight-api");
    __setL1CacheForTests(null);
    const depart = new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10);
    const result = await fetchCheapestPrice(
      "YUL",
      "CUN",
      depart,
      undefined,
      1,
      "USD",
      null,
      { fast: true, forceLive: true },
    );
    expect(result.price?.amount).toBe("900.00");
    expect(fetch).toHaveBeenCalledTimes(2);
  });
});
