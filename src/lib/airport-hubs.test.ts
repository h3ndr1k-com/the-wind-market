import { describe, expect, it } from "vitest";
import { commercialHubFor } from "./airport-hubs";
import { buildDestinations, representativeAirport } from "./destinations";

describe("commercialHubFor", () => {
  it("maps Taipei Songshan to the international Taipei hub", () => {
    expect(commercialHubFor("TSA")).toBe("TPE");
  });

  it("prices Longmen Beach's destination at TPE, not TSA", () => {
    const dest = buildDestinations().find((d) =>
      d.spots.some((s) => s.id === "magong-longmen-beach"),
    );
    expect(dest).toBeDefined();
    expect(representativeAirport(dest!)).toBe("TPE");
  });
});
