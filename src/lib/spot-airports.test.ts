import { describe, expect, it } from "vitest";
import { KITE_SPOTS } from "@/lib/spots-data";
import {
  flagDistantNearestAirports,
  formatViaAirportLabel,
  MAX_AIRPORT_DRIVE_KM,
  pickCheapestAirportPrice,
  pricingAirportsForDestination,
  pricingAirportsForSpot,
  spotAirportDistanceKm,
} from "@/lib/spot-airports";

describe("airport data fixes (PR D regressions)", () => {
  it("maps Puerto Madryn to PMY with REL alt, not BRC", () => {
    const spot = KITE_SPOTS.find((s) => s.id === "puerto-madryn");
    expect(spot).toBeDefined();
    expect(spot!.nearestAirport).toBe("PMY");
    expect(spot!.altAirports).toEqual(["REL"]);
    expect(spot!.transfer).toBeUndefined();
    const toPmy = spotAirportDistanceKm(spot!, "PMY");
    const toBrc = spotAirportDistanceKm(spot!, "BRC");
    expect(toPmy).not.toBeNull();
    expect(toPmy!).toBeLessThan(MAX_AIRPORT_DRIVE_KM);
    expect(toBrc!).toBeGreaterThan(MAX_AIRPORT_DRIVE_KM);
  });

  it("maps Boa Vista to BVC and São Vicente to VXE (not SID)", () => {
    const boa = KITE_SPOTS.find((s) => s.id === "cape-verde-boa-vista");
    const sao = KITE_SPOTS.find((s) => s.id === "cape-verde-sao-vicente");
    expect(boa!.nearestAirport).toBe("BVC");
    expect(boa!.transfer).toBeUndefined();
    expect(sao!.nearestAirport).toBe("VXE");
    expect(sao!.transfer).toBeUndefined();
    expect(spotAirportDistanceKm(boa!, "BVC")!).toBeLessThan(MAX_AIRPORT_DRIVE_KM);
    expect(spotAirportDistanceKm(sao!, "VXE")!).toBeLessThan(MAX_AIRPORT_DRIVE_KM);
    // Sal (SID) is a different island — fine as a long-haul hub historically,
    // but BVC/VXE are the on-island airports we must price.
    expect(spotAirportDistanceKm(boa!, "BVC")!).toBeLessThan(
      spotAirportDistanceKm(boa!, "SID")!,
    );
  });

  it("lists BRI as an alt for Punta Penne (≤150 km)", () => {
    const spot = KITE_SPOTS.find((s) => s.id === "punta-penne");
    expect(spot!.nearestAirport).toBe("BDS");
    expect(spot!.altAirports).toContain("BRI");
    expect(pricingAirportsForSpot(spot!)).toEqual(["BDS", "BRI"]);
    expect(spotAirportDistanceKm(spot!, "BRI")!).toBeLessThanOrEqual(MAX_AIRPORT_DRIVE_KM);
  });
});

describe("pricingAirportsForDestination", () => {
  it("dedupes primary + constituent alts", () => {
    const airports = pricingAirportsForDestination("BDS", [
      {
        id: "a",
        locationSlug: "x",
        name: "A",
        country: "Italy",
        lat: 40.7,
        lon: 17.8,
        conditions: ["flat"],
        skillLevels: ["beginner"],
        bestMonths: [7],
        nearestAirport: "BDS",
        altAirports: ["BRI", "BDS"],
      },
    ]);
    expect(airports).toEqual(["BDS", "BRI"]);
  });
});

describe("formatViaAirportLabel / pickCheapestAirportPrice", () => {
  it("formats via + drive km", () => {
    expect(formatViaAirportLabel("bri", 72.4)).toBe("via BRI · 72 km drive");
    expect(formatViaAirportLabel("BRI", null)).toBe("via BRI");
  });

  it("picks the cheapest airport fare", () => {
    const map = new Map([
      ["BDS", { amount: "2083.00" }],
      ["BRI", { amount: "1976.00" }],
      ["X", null],
    ]);
    expect(pickCheapestAirportPrice(map)).toEqual({
      airport: "BRI",
      price: { amount: "1976.00" },
    });
  });
});

describe("flagDistantNearestAirports", () => {
  it("does not flag the fixed PR D spots as too_far", () => {
    const ids = new Set([
      "puerto-madryn",
      "cape-verde-boa-vista",
      "cape-verde-sao-vicente",
      "punta-penne",
    ]);
    const flags = flagDistantNearestAirports(
      KITE_SPOTS.filter((s) => ids.has(s.id)),
    );
    expect(flags.filter((f) => f.kind === "too_far")).toEqual([]);
  });

  it("would flag legacy Madryn→BRC as too_far", () => {
    const flags = flagDistantNearestAirports([
      {
        id: "legacy-madryn",
        locationSlug: "puerto-madryn",
        name: "Puerto Madryn",
        country: "Argentina",
        lat: -42.77,
        lon: -65.04,
        conditions: ["wave"],
        skillLevels: ["advanced"],
        bestMonths: [1],
        nearestAirport: "BRC",
      },
    ]);
    expect(flags).toHaveLength(1);
    expect(flags[0].kind).toBe("too_far");
    expect(flags[0].distanceKm!).toBeGreaterThan(MAX_AIRPORT_DRIVE_KM);
  });

  it("flags airports with only spot-mean coords available", () => {
    const flags = flagDistantNearestAirports([
      {
        id: "obscure",
        locationSlug: "x",
        name: "Obscure",
        country: "Nowhere",
        lat: 1,
        lon: 1,
        conditions: ["flat"],
        skillLevels: ["beginner"],
        bestMonths: [1],
        nearestAirport: "ZZZ",
      },
    ]);
    expect(flags[0]?.kind).toBe("coords_from_spot_means_only");
  });
});
