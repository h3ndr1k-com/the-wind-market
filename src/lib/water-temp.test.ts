import { describe, expect, it } from "vitest";
import { KITE_SPOTS } from "@/lib/spots-data";
import WATER_TEMPS from "@/lib/spot-water-temps.generated.json";
import { coldWaterBadge, coldWaterLevel, waterTempC } from "@/lib/water-temp";

const temps = WATER_TEMPS as Record<string, number[]>;

describe("cold water level", () => {
  it.each([
    [null, null],
    [20, null],
    [15, null],
    [14.9, "cold"],
    [10, "cold"],
    [9.9, "very-cold"],
    [-1.8, "very-cold"],
  ])("%s °C → %s", (t, level) => {
    expect(coldWaterLevel(t)).toBe(level);
  });
});

describe("generated water temperatures", () => {
  const ids = new Set(KITE_SPOTS.map((s) => s.id));

  it("only covers live spots, with 12 plausible monthly values", () => {
    for (const [id, months] of Object.entries(temps)) {
      expect(ids.has(id), id).toBe(true);
      expect(months).toHaveLength(12);
      for (const t of months) {
        expect(t).toBeGreaterThanOrEqual(-2);
        expect(t).toBeLessThanOrEqual(35);
      }
    }
  });

  it("covers most spots", () => {
    expect(Object.keys(temps).length / ids.size).toBeGreaterThan(0.9);
  });

  it("matches known seasons", () => {
    expect(waterTempC("sylt", 0)!).toBeLessThan(10);
    expect(waterTempC("sylt", 7)!).toBeGreaterThan(15);
    expect(waterTempC("cabarete", 0)!).toBeGreaterThan(24);
  });

  it("gives lakes no temperature and no badge", () => {
    expect(waterTempC("silvaplana-swiss", 6)).toBeNull();
    expect(coldWaterBadge("silvaplana-swiss", 0)).toBeNull();
  });

  it("labels a cold-water spot", () => {
    expect(coldWaterBadge("sylt", 0)).toMatchObject({ level: "very-cold", label: "Very cold water · 4°C" });
    expect(coldWaterBadge("cabarete", 0)).toBeNull();
  });
});
