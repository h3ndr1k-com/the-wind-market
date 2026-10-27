import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  LIVE_QUOTE_REUSE_TTL_MS,
  isFreshLiveQuote,
  liveQuoteSessionKey,
  readLiveQuoteSession,
  writeLiveQuoteSession,
} from "./live-quote-reuse";

describe("isFreshLiveQuote", () => {
  it("accepts a quote younger than the reuse TTL", () => {
    const now = Date.parse("2026-10-27T12:00:00.000Z");
    const checked = new Date(now - 5 * 60 * 1000).toISOString();
    expect(isFreshLiveQuote(checked, now)).toBe(true);
  });

  it("rejects a quote at or past the reuse TTL", () => {
    const now = Date.parse("2026-10-27T12:00:00.000Z");
    expect(isFreshLiveQuote(new Date(now - LIVE_QUOTE_REUSE_TTL_MS).toISOString(), now)).toBe(
      false,
    );
    expect(
      isFreshLiveQuote(new Date(now - LIVE_QUOTE_REUSE_TTL_MS - 1).toISOString(), now),
    ).toBe(false);
  });

  it("rejects missing or invalid timestamps", () => {
    expect(isFreshLiveQuote(null)).toBe(false);
    expect(isFreshLiveQuote(undefined)).toBe(false);
    expect(isFreshLiveQuote("not-a-date")).toBe(false);
  });
});

describe("liveQuoteSessionKey", () => {
  it("folds route, dates, stops, adults, and currency into one key", () => {
    expect(
      liveQuoteSessionKey({
        origin: "yul",
        destination: "sid",
        depart: "2026-11-01",
        returnDate: "2026-11-08",
        adults: 2,
        maxStops: 2,
        currency: "cad",
      }),
    ).toBe("twm:liveQuote:v1:YUL|SID|2026-11-01|2026-11-08|P2|CAP2|CAD");
  });
});

describe("sessionStorage live quote cache", () => {
  const store = new Map<string, string>();

  beforeEach(() => {
    store.clear();
    vi.stubGlobal("sessionStorage", {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => {
        store.set(k, v);
      },
      removeItem: (k: string) => {
        store.delete(k);
      },
      clear: () => store.clear(),
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it("round-trips a fresh entry and expires after the TTL", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-10-27T12:00:00.000Z"));
    const key = liveQuoteSessionKey({
      origin: "YUL",
      destination: "GDN",
      depart: "2026-11-01",
      returnDate: "2026-11-08",
      currency: "CAD",
    });
    const body = { amount: 2102, currency: "CAD", cachedAt: new Date().toISOString() };
    writeLiveQuoteSession(key, body, body.cachedAt);

    expect(readLiveQuoteSession(key)?.body).toEqual(body);

    vi.advanceTimersByTime(LIVE_QUOTE_REUSE_TTL_MS + 1);
    expect(readLiveQuoteSession(key)).toBeNull();
    expect(store.has(key)).toBe(false);
  });
});
