import { describe, expect, it } from "vitest";
import type { GearItem, GearType } from "@/types";
import { resolveRiderThreshold, riderSessionLabel } from "./rider-threshold";

function gear(type: GearType, size: string): GearItem {
  return { id: size, type, size, brand: "", model: "", favorite: false };
}

describe("resolveRiderThreshold", () => {
  it("keeps anonymous sport defaults", () => {
    expect(resolveRiderThreshold("kite", null).lightWindMinKts).toBe(15);
    expect(resolveRiderThreshold("wing", null).lightWindMinKts).toBe(12);
    expect(resolveRiderThreshold("windsurf", null).lightWindMinKts).toBe(12);
  });

  it("uses the lowest matching kite bracket for the rider weight", () => {
    const profile = { weightKg: 70, gear: [gear("kite", "10m")] };
    expect(resolveRiderThreshold("kite", profile)).toEqual({ comfortMinKts: 16, lightWindMinKts: 16, personalized: true });
    expect(resolveRiderThreshold("kite", { ...profile, weightKg: 95 }).lightWindMinKts).toBe(20);
    expect(resolveRiderThreshold("kite", {
      ...profile, gear: [...profile.gear, gear("kite", "13m²")],
    }).lightWindMinKts).toBe(10);
  });

  it("uses wings and sails only for the selected sport", () => {
    const profile = { weightKg: 75, gear: [gear("kite", "13m"), gear("wing", "5m"), gear("windsurf_sail", "5.8m")] };
    expect(resolveRiderThreshold("wing", profile).lightWindMinKts).toBe(16);
    expect(resolveRiderThreshold("windsurf", profile).lightWindMinKts).toBe(20);
    expect(resolveRiderThreshold("wing", { ...profile, gear: [gear("wing_board", "5m")] }).personalized).toBe(false);
  });

  it("falls back for missing weight, malformed sizes and unrepresented gear", () => {
    for (const weightKg of [null, 0, -1, NaN, Infinity]) {
      expect(resolveRiderThreshold("kite", { weightKg, gear: [gear("kite", "13m")] }).personalized).toBe(false);
    }
    for (const size of ["", "13cm", "13m invalid", "-13m", "99m"]) {
      expect(resolveRiderThreshold("kite", { weightKg: 75, gear: [gear("kite", size)] })).toEqual({ comfortMinKts: 15, lightWindMinKts: 15, personalized: false });
    }
    expect(resolveRiderThreshold("kite", { weightKg: 75, gear: [] }).personalized).toBe(false);
  });
});

describe("light-wind thresholds", () => {
  it("widens a 4.5m wing using the weight-specific finder rather than the unweighted 12kt chart", () => {
    expect(resolveRiderThreshold("wing", { weightKg: 75, gear: [gear("wing", "4.5m")] }))
      .toEqual({ comfortMinKts: 20, lightWindMinKts: 17, personalized: true });
    expect(resolveRiderThreshold("wing", { weightKg: 55, gear: [gear("wing", "4.5m")] }).lightWindMinKts).toBe(12);
  });

  it("supports the vendor-grounded 8kt case without extrapolating missing sizes", () => {
    expect(resolveRiderThreshold("wing", { weightKg: 75, gear: [gear("wing", "6m")] }))
      .toEqual({ comfortMinKts: 12, lightWindMinKts: 8, personalized: true });
    expect(resolveRiderThreshold("wing", { weightKg: 75, gear: [gear("wing", "6.2m")] }).personalized).toBe(false);
  });

  it("falls back per cell and leaves windsurf at its existing comfort threshold", () => {
    expect(resolveRiderThreshold("wing", { weightKg: 75, gear: [gear("wing", "5m")] }))
      .toEqual({ comfortMinKts: 16, lightWindMinKts: 16, personalized: true });
    expect(resolveRiderThreshold("windsurf", { weightKg: 75, gear: [gear("windsurf_sail", "5.8m")] }))
      .toEqual({ comfortMinKts: 20, lightWindMinKts: 20, personalized: true });
  });

  it("selects the lowest threshold across all owned rigs and ignores unrelated gear", () => {
    const profile = { weightKg: 75, gear: [gear("wing", "4.5m"), gear("wing", "6m"), gear("kite", "13m")] };
    expect(resolveRiderThreshold("wing", profile)).toEqual({ comfortMinKts: 12, lightWindMinKts: 8, personalized: true });
  });
});

describe("riderSessionLabel", () => {
  const threshold = { comfortMinKts: 20, lightWindMinKts: 17, personalized: true };
  it("labels light-wind forecasts below comfort and keeps comfortable copy above it", () => {
    expect(riderSessionLabel(threshold, 17)).toBe("Light-wind session · 17kt");
    expect(riderSessionLabel(threshold, 19)).toBe("Light-wind session · 19kt");
    expect(riderSessionLabel(threshold, 20)).toBe("Tuned for your quiver · 17+ kts");
  });
  it("does not label below-minimum, missing, or anonymous forecasts as sessions", () => {
    expect(riderSessionLabel(threshold, 16)).toBeNull();
    expect(riderSessionLabel(threshold, null)).toBeNull();
    expect(riderSessionLabel(threshold, NaN)).toBeNull();
    expect(riderSessionLabel({ ...threshold, personalized: false }, 18)).toBeNull();
  });
});
