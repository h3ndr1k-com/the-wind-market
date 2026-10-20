import { describe, expect, it } from "vitest";
import {
  currencyForAirport,
  currencyForAirportOrNull,
  FALLBACK_CURRENCY,
} from "./airport-currencies";

describe("currencyForAirportOrNull", () => {
  it("maps Berlin (BER) to EUR without treating it as unknown", () => {
    expect(currencyForAirportOrNull("BER")).toBe("EUR");
    expect(currencyForAirportOrNull("ber")).toBe("EUR");
  });

  it("maps CAD/USD hubs", () => {
    expect(currencyForAirportOrNull("YUL")).toBe("CAD");
    expect(currencyForAirportOrNull("JFK")).toBe("USD");
  });

  it("returns null for blank or unknown codes", () => {
    expect(currencyForAirportOrNull(null)).toBeNull();
    expect(currencyForAirportOrNull("")).toBeNull();
    expect(currencyForAirportOrNull("ZZZ")).toBeNull();
  });
});

describe("currencyForAirport", () => {
  it("falls back to EUR for unknown airports", () => {
    expect(currencyForAirport("ZZZ")).toBe(FALLBACK_CURRENCY);
    expect(currencyForAirport(null)).toBe(FALLBACK_CURRENCY);
  });
});
