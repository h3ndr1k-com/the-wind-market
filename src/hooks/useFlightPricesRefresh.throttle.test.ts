// @vitest-environment jsdom
/**
 * Behaviour of useFlightPricesRefresh against a stubbed /api/flights/price:
 * only real throttling (Duffel 429 → reason "rate_limited") is labelled busy,
 * and a revisit re-quotes only the still-throttled routes.
 */
import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PriceRoute } from "./useFlightPricesBatch";

vi.mock("@/hooks/useCurrency", () => ({
  useCurrency: () => ({ currency: "USD" }),
}));

const THROTTLED = "JFK|LIS";
const BROKEN = "JFK|XXX";

const routes: PriceRoute[] = [
  { origin: "JFK", destination: "LIS", depart: "2027-01-10", returnDate: "2027-01-17", adults: 1 },
  { origin: "JFK", destination: "XXX", depart: "2027-01-10", returnDate: "2027-01-17", adults: 1 },
] as PriceRoute[];

type Reply = "rate_limited" | "api_error" | "price" | "hang";
let replies: Record<string, Reply>;
let calls: string[];

function respond(kind: Reply): Response {
  if (kind === "price") {
    return new Response(JSON.stringify({ amount: 412, currency: "USD", cachedAt: "2027-01-01T00:00:00Z" }), { status: 200 });
  }
  if (kind === "api_error") {
    return new Response(JSON.stringify({ error: "flight_api_unavailable", reason: "api_error" }), { status: 503 });
  }
  return new Response(JSON.stringify({ amount: null, reason: "rate_limited" }), { status: 200 });
}

async function load() {
  vi.resetModules();
  return await import("./useFlightPricesBatch");
}

async function settle(ms = 0) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: false });
  vi.spyOn(console, "log").mockImplementation(() => {});
  calls = [];
  replies = { [THROTTLED]: "rate_limited", [BROKEN]: "api_error" };
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string) => {
      const u = new URL(input);
      const k = `${u.searchParams.get("origin")}|${u.searchParams.get("destination")}`;
      calls.push(k);
      if (replies[k] === "hang") return new Promise<Response>(() => {});
      return respond(replies[k]);
    }),
  );
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("useFlightPricesRefresh throttling", () => {
  it("labels only the 429 route busy, never the api_error route", async () => {
    const m = await load();
    const { result } = renderHook(() => m.useFlightPricesRefresh(routes, null, "USD"));
    await settle(0);
    await settle(m.LIVE_RETRY_DELAY_MS + 10);
    const keys = routes.map((r) => m.routeKey({ ...r, maxStops: null }));
    expect(result.current.settled).toBe(true);
    expect(calls.sort()).toEqual([THROTTLED, THROTTLED, BROKEN, BROKEN]); // one retry each
    expect([...result.current.rateLimited]).toEqual([keys[0]]);
  });

  it("revisit: cooldown keeps busy without fetching; after the window it re-quotes only the throttled route", async () => {
    const m = await load();
    const keys = routes.map((r) => m.routeKey({ ...r, maxStops: null }));
    const first = renderHook(() => m.useFlightPricesRefresh(routes, null, "USD"));
    await settle(0);
    await settle(m.LIVE_RETRY_DELAY_MS + 10);
    first.unmount();

    calls = [];
    const cool = renderHook(() => m.useFlightPricesRefresh(routes, null, "USD"));
    await settle(0);
    expect(calls).toEqual([]);
    expect(cool.result.current.settled).toBe(true);
    expect([...cool.result.current.rateLimited]).toEqual([keys[0]]);
    cool.unmount();

    await settle(m.LIVE_RETRY_DELAY_MS);
    replies[THROTTLED] = "price";
    calls = [];
    const back = renderHook(() => m.useFlightPricesRefresh(routes, null, "USD"));
    await settle(0);
    await settle(200);
    expect(calls).toEqual([THROTTLED]);
    expect(back.result.current.settled).toBe(true);
    expect(back.result.current.updates.get(keys[0])?.amount).toBe("412");
    expect(back.result.current.rateLimited.size).toBe(0);
  });

  it("stops re-quoting after the revisit budget and drops the busy label then", async () => {
    const m = await load();
    const keys = routes.map((r) => m.routeKey({ ...r, maxStops: null }));
    const first = renderHook(() => m.useFlightPricesRefresh(routes, null, "USD"));
    await settle(0);
    await settle(m.LIVE_RETRY_DELAY_MS + 10);
    first.unmount();
    for (let i = 0; i < m.MAX_THROTTLED_REVISITS; i++) {
      await settle(m.LIVE_RETRY_DELAY_MS);
      calls = [];
      const h = renderHook(() => m.useFlightPricesRefresh(routes, null, "USD"));
      await settle(200);
      expect(calls).toEqual([THROTTLED]);
      expect([...h.result.current.rateLimited]).toEqual([keys[0]]);
      h.unmount();
    }
    await settle(m.LIVE_RETRY_DELAY_MS);
    calls = [];
    const done = renderHook(() => m.useFlightPricesRefresh(routes, null, "USD"));
    await settle(200);
    expect(calls).toEqual([]);
    expect(done.result.current.settled).toBe(true);
    expect(done.result.current.rateLimited.size).toBe(0);
  });

  it("same-scope revisit (filter round-trip, no remount) also drops busy once the budget is spent", async () => {
    const m = await load();
    const other = [routes[0]];
    const h = renderHook(({ r }) => m.useFlightPricesRefresh(r, null, "USD"), {
      initialProps: { r: routes },
    });
    await settle(0);
    await settle(m.LIVE_RETRY_DELAY_MS + 10);
    // Spend the budget for `routes` via filter round-trips (sig changes and back).
    for (let i = 0; i < m.MAX_THROTTLED_REVISITS; i++) {
      h.rerender({ r: other });
      await settle(m.LIVE_RETRY_DELAY_MS * 3);
      h.rerender({ r: routes });
      await settle(m.LIVE_RETRY_DELAY_MS + 200);
    }
    h.rerender({ r: other });
    await settle(m.LIVE_RETRY_DELAY_MS * 3);
    calls = [];
    h.rerender({ r: routes });
    await settle(200);
    expect(calls).toEqual([]);
    expect(h.result.current.settled).toBe(true);
    expect(h.result.current.rateLimited.size).toBe(0);
  });

  it("an aborted retry revisit still spends the revisit and restarts the cooldown", async () => {
    const m = await load();
    const keys = routes.map((r) => m.routeKey({ ...r, maxStops: null }));
    const first = renderHook(() => m.useFlightPricesRefresh(routes, null, "USD"));
    await settle(0);
    await settle(m.LIVE_RETRY_DELAY_MS + 10);
    first.unmount();

    // Retry revisit: its request reaches the API, then the user leaves mid-flight.
    await settle(m.LIVE_RETRY_DELAY_MS);
    replies[THROTTLED] = "hang";
    calls = [];
    const away = renderHook(() => m.useFlightPricesRefresh(routes, null, "USD"));
    await settle(0);
    expect(calls).toEqual([THROTTLED]);
    away.unmount();

    // Coming straight back is inside the restarted window: no re-quote, still busy.
    calls = [];
    const back = renderHook(() => m.useFlightPricesRefresh(routes, null, "USD"));
    await settle(0);
    expect(calls).toEqual([]);
    expect([...back.result.current.rateLimited]).toEqual([keys[0]]);
    back.unmount();

    // One more aborted retry spends the budget; afterwards nothing re-quotes.
    await settle(m.LIVE_RETRY_DELAY_MS);
    const again = renderHook(() => m.useFlightPricesRefresh(routes, null, "USD"));
    await settle(0);
    again.unmount();
    await settle(m.LIVE_RETRY_DELAY_MS);
    calls = [];
    const done = renderHook(() => m.useFlightPricesRefresh(routes, null, "USD"));
    await settle(200);
    expect(calls).toEqual([]);
    expect(done.result.current.rateLimited.size).toBe(0);
  });
});
