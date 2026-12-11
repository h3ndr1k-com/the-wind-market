import { describe, expect, it } from "vitest";
import { KITE_SPOTS } from "@/lib/spots-data";
import WATER_TEMPS from "@/lib/spot-water-temps.generated.json";
import { WIND_NOT_MODELLED, notModelledNote, windNotModelled } from "@/lib/climatology-coverage";

describe("wind not modelled", () => {
  const ids = new Set(KITE_SPOTS.map((s) => s.id));

  it("only lists live spots", () => {
    for (const id of Object.keys(WIND_NOT_MODELLED)) expect(ids.has(id), id).toBe(true);
  });

  it("marks lakes, rivers and gorges, not sea spots", () => {
    expect(windNotModelled("silvaplana-swiss")).toBe("lake");
    expect(windNotModelled("hood-river-event-site")).toBe("gorge");
    expect(windNotModelled("cabarete")).toBeNull();
    expect(notModelledNote("cabarete")).toBeNull();
    expect(notModelledNote("malcesine-garda")).toMatch(/^Wind not modelled: this is a lake spot/);
  });

  it("covers every spot that has no sea temperature because it is inland water", () => {
    // Spots with no NOAA sea temperature are fresh water, fjords or bad
    // coordinates (see water-temp.test.ts). Every one of them that is not a
    // fjord or a known coordinate error must be marked here.
    const temps = WATER_TEMPS as Record<string, number[]>;
    const notInland = new Set([
      "la-baie-saguenay",
      "canada-kitimat",
      "aceh",
      "brisbane-brighton-kitebeach",
      "canoa-ecuador",
      "playa-copa-chile",
      "south-of-oslo",
    ]);
    const inland = KITE_SPOTS.map((s) => s.id).filter((id) => !(id in temps) && !notInland.has(id));
    for (const id of inland) expect(windNotModelled(id), id).not.toBeNull();
  });
});
