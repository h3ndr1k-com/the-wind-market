import { describe, expect, it } from "vitest";
import type { KiteSpot } from "@/types";
import {
  buildDestinations,
  destinationDisplayName,
  destinationDedupeKey,
  destinationForSpot,
} from "./destinations";
import { KITE_SPOTS } from "./spots-data";

function spot(overrides: Partial<KiteSpot> & Pick<KiteSpot, "id" | "locationSlug">): KiteSpot {
  return {
    name: overrides.id,
    country: "Sri Lanka",
    lat: 7,
    lon: 80,
    conditions: [],
    skillLevels: [],
    bestMonths: [],
    nearestAirport: "CMB",
    ...overrides,
  };
}

describe("buildDestinations", () => {
  it("includes the imported Sri Lanka spots that previously lacked destination ids", () => {
    const destinations = buildDestinations();

    expect(destinations.find((destination) => destination.id === "cmb_0")?.spots.map((item) => item.id))
      .toContain("arugam-bay");
    expect(destinations.find((destination) => destination.id === "cmb_1")?.spots.map((item) => item.id))
      .toContain("kappalady-kalpitya");
    expect(destinationForSpot("arugam-bay")?.id).toBe("cmb_0");
    expect(destinationForSpot("kappalady-kalpitya")?.id).toBe("cmb_1");
  });

  it("keeps a legacy spot by reusing its location's unambiguous destination id", () => {
    const destinations = buildDestinations([
      spot({ id: "kalpitiya-lagoon", locationSlug: "kalpitiya", destinationId: "cmb_1" }),
      spot({ id: "kappalady-kalpitya", locationSlug: "kalpitiya" }),
    ]);

    expect(destinations).toHaveLength(1);
    expect(destinations[0].id).toBe("cmb_1");
    expect(destinations[0].spots.map((item) => item.id)).toEqual([
      "kalpitiya-lagoon",
      "kappalady-kalpitya",
    ]);
  });

  it("does not guess when one location maps to multiple destination ids", () => {
    const destinations = buildDestinations([
      spot({ id: "one", locationSlug: "ambiguous", destinationId: "cmb_0" }),
      spot({ id: "two", locationSlug: "ambiguous", destinationId: "cmb_1" }),
      spot({ id: "legacy", locationSlug: "ambiguous" }),
    ]);

    expect(destinations.flatMap((destination) => destination.spots).map((item) => item.id)).not.toContain("legacy");
  });

  it("titles Îles-de-la-Madeleine once (Cap-aux-Meules is an alias)", () => {
    const ygr = buildDestinations(KITE_SPOTS).find((d) => d.id === "ygr");
    expect(ygr).toBeDefined();
    expect(destinationDisplayName(ygr!)).toBe("Îles-de-la-Madeleine");
    expect(ygr!.spots.some((s) => s.id === "canada-magdalen")).toBe(false);
  });

  it("titles Rodrigues separately from mainland Mauritius (distinct dedupe keys)", () => {
    const destinations = buildDestinations(KITE_SPOTS);
    const mru = destinations.find((d) => d.id === "mru");
    const rrg = destinations.find((d) => d.id === "rrg");
    expect(mru).toBeDefined();
    expect(rrg).toBeDefined();
    expect(destinationDisplayName(mru!)).toBe("Mauritius");
    expect(destinationDisplayName(rrg!)).toBe("Rodrigues");
    expect(destinationDedupeKey(mru!)).not.toBe(destinationDedupeKey(rrg!));
  });
});
