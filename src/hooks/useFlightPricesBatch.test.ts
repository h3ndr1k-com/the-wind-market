import { describe, it, expect } from "vitest";
import { routeKey } from "./useFlightPricesBatch";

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
