import { describe, expect, it } from "vitest";
import type { FlightPrice } from "@/types";
import {
  fareChangedFromCard,
  parseAirportsParam,
  pickFlightsPreviewPrice,
} from "./flights-preview-price";

const fare = (amount: string, currency = "CAD"): FlightPrice => ({
  amount,
  currency,
  isRoundTrip: true,
  deepLinkUrl: "",
  flightOfferId: "",
  lastTicketingDate: null,
});

describe("fareChangedFromCard", () => {
  it("reports the card amount when the shown fare moved more than 2%", () => {
    expect(fareChangedFromCard(fare("1350"), fare("1240"))).toBe(1240);
    expect(fareChangedFromCard(fare("1100"), fare("1240"))).toBe(1240);
  });
  it("stays quiet for rounding noise, the handoff itself, or another currency", () => {
    const q = fare("1240");
    expect(fareChangedFromCard(fare("1250"), q)).toBeNull();
    expect(fareChangedFromCard(q, q)).toBeNull();
    expect(fareChangedFromCard(fare("900", "USD"), q)).toBeNull();
    expect(fareChangedFromCard(null, q)).toBeNull();
    expect(fareChangedFromCard(fare("1350"), null)).toBeNull();
  });
});

describe("parseAirportsParam", () => {
  it("keeps unique valid IATA codes in order", () => {
    expect(parseAirportsParam("bri, BDS,BRI,xx,TOOLONG,")).toEqual(["BRI", "BDS"]);
    expect(parseAirportsParam(null)).toEqual([]);
  });
});

describe("pickFlightsPreviewPrice", () => {
  it("prefers a live fare in the trip currency, else the handoff", () => {
    const live = fare("1300");
    const quoted = fare("1240");
    expect(pickFlightsPreviewPrice(live, quoted, "CAD")).toBe(live);
    expect(pickFlightsPreviewPrice(fare("900", "USD"), quoted, "CAD")).toBe(quoted);
    expect(pickFlightsPreviewPrice(null, quoted, "CAD")).toBe(quoted);
  });
});
