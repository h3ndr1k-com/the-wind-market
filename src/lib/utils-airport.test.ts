import { describe, expect, it } from "vitest";
import {
  findGeolocationAirportByCode,
  findNearestAirport,
  haversineDistance,
} from "./utils";

describe("geolocation airport lookup", () => {
  it("maps downtown Montreal to YUL rather than Toronto", () => {
    const nearest = findNearestAirport(45.5019, -73.5674);
    expect(nearest.code).toBe("YUL");
    expect(nearest.city).toBe("Montreal");
  });

  it("keeps Toronto mapped to YYZ", () => {
    expect(findNearestAirport(43.6532, -79.3832).code).toBe("YYZ");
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
