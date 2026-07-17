import { describe, it, expect } from "vitest";
import { routeKey, shouldPersistSpaPrice } from "./useFlightPricesBatch";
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
