/**
 * Pure regression for the Berlin→EUR origin bug: currencyForAirport used to
 * return FALLBACK ("EUR") for both BER and unknown codes, and useCurrency
 * skipped any derived === FALLBACK — so BER fell through to en-US → USD.
 *
 * Full hook rendering needs a DOM + profile mocks; this pins the OrNull
 * contract the hook now relies on.
 */
import { describe, expect, it } from "vitest";
import {
  currencyForAirport,
  currencyForAirportOrNull,
  FALLBACK_CURRENCY,
} from "@/lib/airport-currencies";

describe("EUR origin must not be treated as unknown fallback", () => {
  it("BER is known EUR while ZZZ is unknown", () => {
    expect(currencyForAirport("BER")).toBe("EUR");
    expect(currencyForAirport("ZZZ")).toBe(FALLBACK_CURRENCY);
    // The equality that broke Auto for Berlin:
    expect(currencyForAirport("BER")).toBe(currencyForAirport("ZZZ"));
    // OrNull distinguishes them — useCurrency must use this:
    expect(currencyForAirportOrNull("BER")).toBe("EUR");
    expect(currencyForAirportOrNull("ZZZ")).toBeNull();
  });
});
