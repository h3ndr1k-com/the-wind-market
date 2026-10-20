import { describe, expect, it } from "vitest";
import { resolveDealsCurrency } from "./useDealsCurrency";

const profile = {
  preferences: { currency: null as string | null, windSpeedUnit: "knots" as const },
  homeAirport: "YUL",
  homeBase: "Montreal, Canada",
};

describe("resolveDealsCurrency", () => {
  it("prefers trip origin over profile home base", () => {
    const r = resolveDealsCurrency("BER", null, profile);
    expect(r.currency).toBe("EUR");
    expect(r.source).toBe("origin");
  });

  it("honours an explicit filter override", () => {
    const r = resolveDealsCurrency("BER", "GBP", profile);
    expect(r.currency).toBe("GBP");
    expect(r.isAuto).toBe(false);
  });
});
