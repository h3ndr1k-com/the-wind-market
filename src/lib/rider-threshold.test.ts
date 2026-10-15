import { describe, expect, it } from "vitest";
import type { GearItem, GearType } from "@/types";
import { resolveRiderThreshold } from "./rider-threshold";

function gear(type: GearType, size: string): GearItem {
  return { id: size, type, size, brand: "", model: "", favorite: false };
}

describe("resolveRiderThreshold", () => {
  it("keeps anonymous sport defaults", () => {
    expect(resolveRiderThreshold("kite", null).minWindKts).toBe(15);
    expect(resolveRiderThreshold("wing", null).minWindKts).toBe(12);
    expect(resolveRiderThreshold("windsurf", null).minWindKts).toBe(12);
  });

  it("uses the lowest matching kite bracket for the rider weight", () => {
    const profile = { weightKg: 70, gear: [gear("kite", "10m")] };
    expect(resolveRiderThreshold("kite", profile)).toEqual({ minWindKts: 16, personalized: true });
    expect(resolveRiderThreshold("kite", { ...profile, weightKg: 95 }).minWindKts).toBe(20);
    expect(resolveRiderThreshold("kite", {
      ...profile, gear: [...profile.gear, gear("kite", "13m²")],
    }).minWindKts).toBe(12);
  });

  it("uses wings and sails only for the selected sport", () => {
    const profile = { weightKg: 75, gear: [gear("kite", "13m"), gear("wing", "5m"), gear("windsurf_sail", "5.8m")] };
    expect(resolveRiderThreshold("wing", profile).minWindKts).toBe(16);
    expect(resolveRiderThreshold("windsurf", profile).minWindKts).toBe(20);
    expect(resolveRiderThreshold("wing", { ...profile, gear: [gear("wing_board", "5m")] }).personalized).toBe(false);
  });

  it("falls back for missing weight, malformed sizes and unrepresented gear", () => {
    for (const weightKg of [null, 0, -1, NaN, Infinity]) {
      expect(resolveRiderThreshold("kite", { weightKg, gear: [gear("kite", "13m")] }).personalized).toBe(false);
    }
    for (const size of ["", "13cm", "13m invalid", "-13m", "99m"]) {
      expect(resolveRiderThreshold("kite", { weightKg: 75, gear: [gear("kite", size)] })).toEqual({ minWindKts: 15, personalized: false });
    }
    expect(resolveRiderThreshold("kite", { weightKg: 75, gear: [] }).personalized).toBe(false);
  });
});
