import { describe, expect, it } from "vitest";
import { resolveFlightsPreviewCurrency } from "./flights-preview-currency";
import { pickFlightsPreviewPrice } from "./flights-preview-price";
import type { FlightPrice } from "@/types";

const usHomeProfile = {
  preferences: { currency: null as string | null, windSpeedUnit: "knots" as const },
  homeAirport: "JFK",
  homeBase: "New York, USA",
};

const baseQuote: FlightPrice = {
  amount: "500",
  currency: "CAD",
  isRoundTrip: true,
  deepLinkUrl: "",
  flightOfferId: "",
  lastTicketingDate: null,
};

describe("resolveFlightsPreviewCurrency", () => {
  it("uses CAD for YUL when profile home is in the US (matches /deals)", () => {
    expect(
      resolveFlightsPreviewCurrency({
        origin: "YUL",
        urlCurrency: null,
        quotedCurrency: null,
        profile: usHomeProfile,
      }),
    ).toBe("CAD");
  });

  it("prefers explicit URL currency over origin inference", () => {
    expect(
      resolveFlightsPreviewCurrency({
        origin: "YUL",
        urlCurrency: "GBP",
        quotedCurrency: "CAD",
        profile: usHomeProfile,
      }),
    ).toBe("GBP");
  });
});

describe("pickFlightsPreviewPrice", () => {
  it("with YUL selected, preview stays CAD and never shows USD from a mismatched live quote", () => {
    const quoted = { ...baseQuote, currency: "CAD", amount: "612" };
    const liveUsd = { ...baseQuote, currency: "USD", amount: "450" };
    const picked = pickFlightsPreviewPrice(liveUsd, quoted, "CAD");
    expect(picked?.currency).toBe("CAD");
    expect(picked?.currency).not.toBe("USD");
  });

  it("accepts a live quote when currency matches", () => {
    const quoted = { ...baseQuote, currency: "CAD", amount: "612" };
    const liveCad = { ...baseQuote, currency: "CAD", amount: "598" };
    expect(pickFlightsPreviewPrice(liveCad, quoted, "CAD")).toBe(liveCad);
  });
});
