import { describe, it, expect } from "vitest";
import { COLD_TRIP_C, typicalAirTempC, isColdTrip } from "./scoring";
import { KITE_SPOTS } from "./spots-data";
import type { RankedSpot } from "@/types";

const byId = (id: string) => {
  const s = KITE_SPOTS.find((x) => x.id === id);
  if (!s) throw new Error(id);
  return s;
};
const DEC = 11;
const JAN = 0;
const JUL = 6;

describe("typicalAirTempC (estimate until ERA5 temperatures are loaded)", () => {
  it("marks northern-Europe winter as cold and Central America as warm", () => {
    expect(typicalAirTempC(byId("sylt"), DEC)).toBeLessThan(COLD_TRIP_C);
    expect(typicalAirTempC(byId("romo"), DEC)).toBeLessThan(COLD_TRIP_C);
    expect(typicalAirTempC(byId("cape-cod"), DEC)).toBeLessThan(COLD_TRIP_C);
    expect(typicalAirTempC(byId("popoyo"), DEC)).toBeGreaterThanOrEqual(COLD_TRIP_C);
    expect(typicalAirTempC(byId("cabarete"), JAN)).toBeGreaterThanOrEqual(COLD_TRIP_C);
  });

  it("flips seasons in the southern hemisphere", () => {
    const madryn = byId("puerto-madryn");
    expect(typicalAirTempC(madryn, JAN)).toBeGreaterThan(typicalAirTempC(madryn, JUL));
    expect(typicalAirTempC(byId("sylt"), JUL)).toBeGreaterThan(typicalAirTempC(byId("sylt"), JAN));
  });

  it("prefers measured monthly temperatures when present", () => {
    const s = { ...byId("sylt"), meanAirTempCByMonth: Array(12).fill(21) };
    expect(typicalAirTempC(s, DEC)).toBe(21);
  });

  it("isColdTrip only flags known cold trips", () => {
    expect(isColdTrip({ tripAirTempC: 10 } as RankedSpot)).toBe(true);
    expect(isColdTrip({ tripAirTempC: 25 } as RankedSpot)).toBe(false);
    expect(isColdTrip({} as RankedSpot)).toBe(false);
  });
});
