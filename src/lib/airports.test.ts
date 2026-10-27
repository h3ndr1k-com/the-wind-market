import { describe, expect, it } from "vitest";
import { airportCityLabel, getAirportByIata } from "./airports";

describe("airportCityLabel", () => {
  it("labels Gibraltar as Gibraltar, not Spain", () => {
    expect(getAirportByIata("GIB")?.city).toBe("Gibraltar");
    expect(airportCityLabel("GIB")).toBe("Gibraltar");
  });

  it("labels Aruba airport as Aruba, not Bonaire", () => {
    expect(getAirportByIata("AUA")?.city).toBe("Aruba");
    expect(airportCityLabel("AUA")).toBe("Aruba");
  });

  it("labels curated Caribbean hubs by city", () => {
    expect(airportCityLabel("ANU")).toBe("Antigua");
    expect(airportCityLabel("SVD")).toBe("St. Vincent");
    expect(airportCityLabel("UNI")).toBe("Union Island");
  });

  it("falls back to IATA when unknown", () => {
    expect(airportCityLabel("ZZZ")).toBe("ZZZ");
  });
});
