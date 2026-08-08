import { describe, expect, it } from "vitest";
import {
  findNearestAirport,
  getAirportByIata,
  searchAirports,
} from "./airports";
import {
  findGeolocationAirportByCode,
  findNearestAirport as findNearestUtils,
  haversineDistance,
} from "./utils";
import { getOriginRef } from "./origin-coords";
import { suggestAirports, isKnownAirport } from "./city-airports";

describe("airport catalog — Quebec City / Winnipeg coverage", () => {
  it("finds Quebec City by city name and IATA", () => {
    const byCity = searchAirports("Quebec City", 5);
    expect(byCity.some((a) => a.iata === "YQB")).toBe(true);

    const byIata = searchAirports("YQB", 1);
    expect(byIata[0]?.iata).toBe("YQB");
    expect(getAirportByIata("YQB")?.city).toBe("Quebec City");
  });

  it("finds Winnipeg by city name and IATA", () => {
    expect(searchAirports("Winnipeg", 5).some((a) => a.iata === "YWG")).toBe(true);
    expect(getAirportByIata("YWG")?.city).toBe("Winnipeg");
  });

  it("matches accented Québec via diacritic-insensitive search", () => {
    const hits = searchAirports("Québec", 8);
    expect(hits.some((a) => a.iata === "YQB")).toBe(true);
  });

  it("exposes YQB/YWG to profile suggestAirports and deals from= trust", () => {
    expect(suggestAirports("Quebec").some((a) => a.iata === "YQB")).toBe(true);
    expect(isKnownAirport("YQB")).toBe(true);
    expect(isKnownAirport("YWG")).toBe(true);
    expect(isKnownAirport("ZZZ")).toBe(false);
  });

  it("maps currency from generated ISO table (Fiji NAN → FJD)", () => {
    expect(getAirportByIata("NAN")?.currency).toBe("FJD");
    expect(getAirportByIata("YQB")?.currency).toBe("CAD");
  });

  it("resolves origin coords for YQB distance ranking", () => {
    const ref = getOriginRef("YQB");
    expect(ref).not.toBeNull();
    expect(ref!.iata).toBe("YQB");
    expect(ref!.lat).toBeCloseTo(46.79, 1);
    expect(ref!.lon).toBeCloseTo(-71.39, 1);
  });
});

describe("geolocation airport lookup", () => {
  it("maps downtown Montreal to YUL rather than Toronto", () => {
    const nearest = findNearestUtils(45.5019, -73.5674);
    expect(nearest.code).toBe("YUL");
    expect(nearest.city).toBe("Montreal");
  });

  it("maps Quebec City to YQB", () => {
    // Downtown Quebec City (~46.81, -71.21)
    const nearest = findNearestAirport(46.8139, -71.208);
    expect(nearest.iata).toBe("YQB");
  });

  it("keeps Toronto mapped to YYZ", () => {
    expect(findNearestUtils(43.6532, -79.3832).code).toBe("YYZ");
  });

  it("makes the legacy Montreal-to-Toronto error detectable", () => {
    const montreal = { lat: 45.5019, lon: -73.5674 };
    const yul = findGeolocationAirportByCode("YUL");
    const yyz = findGeolocationAirportByCode("YYZ");
    expect(yul).toBeDefined();
    expect(yyz).toBeDefined();
    expect(haversineDistance(montreal.lat, montreal.lon, yul!.lat, yul!.lon)).toBeLessThan(100);
    expect(haversineDistance(montreal.lat, montreal.lon, yyz!.lat, yyz!.lon)).toBeGreaterThan(250);
  });
});
