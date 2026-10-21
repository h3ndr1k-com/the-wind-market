import { describe, it, expect } from "vitest";
import {
  rideableThresholdFor,
  minWindForGearSize,
  minWindForSizeM,
  gearTypeForSport,
} from "./rideable-threshold";
import { SPORT_CONFIG } from "./sport-config";

describe("gearTypeForSport", () => {
  it("maps each sport to its size-bearing gear type", () => {
    expect(gearTypeForSport("kite")).toBe("kite");
    expect(gearTypeForSport("wing")).toBe("wing");
    expect(gearTypeForSport("windsurf")).toBe("windsurf_sail");
  });
});

describe("minWindForGearSize / kite table", () => {
  it("12m kite → 15 kt (existing kite sweet-spot floor)", () => {
    expect(minWindForGearSize("kite", "12m")).toBe(15);
  });

  it("numeric kite sizes match the string table", () => {
    expect(minWindForSizeM("kite", 12)).toBe(15);
    expect(minWindForSizeM("kite", 18)).toBe(9);
    expect(minWindForSizeM("kite", 5)).toBe(28);
  });
});

describe("rideableThresholdFor — sport baseline (no gear)", () => {
  it("kite → 12 (sport baseline)", () => {
    expect(rideableThresholdFor("kite", []).threshold).toBe(12);
    expect(rideableThresholdFor("kite", []).quiverMinWind).toBeNull();
  });

  it("wing → 12 (sport minKts)", () => {
    const r = rideableThresholdFor("wing", []);
    expect(r.threshold).toBe(SPORT_CONFIG.wing.minKts);
    expect(r.threshold).toBe(12);
    expect(r.quiverMinWind).toBeNull();
  });

  it("windsurf → 12", () => {
    const r = rideableThresholdFor("windsurf", []);
    expect(r.threshold).toBe(12);
    expect(r.quiverMinWind).toBeNull();
  });
});

describe("rideableThresholdFor — quiver for active sport", () => {
  it("kite with 12m → threshold 15, banner quiverMinWind set", () => {
    const r = rideableThresholdFor("kite", [{ type: "kite", size: "12m" }]);
    expect(r.threshold).toBe(15);
    expect(r.quiverMinWind).toBe(15);
  });

  it("kite with mixed quiver uses lowest-wind (largest) kite", () => {
    const r = rideableThresholdFor("kite", [
      { type: "kite", size: "9m" },
      { type: "kite", size: "14m" },
    ]);
    expect(r.threshold).toBe(13); // 14m
    expect(r.quiverMinWind).toBe(13);
  });

  it("wing with light wing (~6m) → ~8–10 kt", () => {
    const r = rideableThresholdFor("wing", [{ type: "wing", size: "6m" }]);
    expect(r.threshold).toBeGreaterThanOrEqual(8);
    expect(r.threshold).toBeLessThanOrEqual(10);
    expect(r.quiverMinWind).toBe(r.threshold);
  });

  it("wing with 5m → 10 kt", () => {
    expect(rideableThresholdFor("wing", [{ type: "wing", size: "5m" }]).threshold).toBe(
      10,
    );
  });

  it("windsurf with large freeride sail (~8.5m) → ~8–10 kt", () => {
    const r = rideableThresholdFor("windsurf", [
      { type: "windsurf_sail", size: "8.5m" },
    ]);
    expect(r.threshold).toBeGreaterThanOrEqual(8);
    expect(r.threshold).toBeLessThanOrEqual(10);
  });

  it("windsurf with 7m sail → 12 kt (sport-aligned mid quiver)", () => {
    expect(
      rideableThresholdFor("windsurf", [{ type: "windsurf_sail", size: "7m" }])
        .threshold,
    ).toBe(12);
  });
});

describe("rideableThresholdFor — sport isolation", () => {
  it("kite gear still wins when sport is kite (ignores wings)", () => {
    const r = rideableThresholdFor("kite", [
      { type: "kite", size: "12m" },
      { type: "wing", size: "6m" },
    ]);
    expect(r.threshold).toBe(15);
    expect(r.quiverMinWind).toBe(15);
  });

  it("wing mode ignores kite gear and uses sport baseline", () => {
    const r = rideableThresholdFor("wing", [{ type: "kite", size: "12m" }]);
    expect(r.threshold).toBe(12);
    expect(r.quiverMinWind).toBeNull();
  });

  it("wing mode uses wing gear, not kite", () => {
    const r = rideableThresholdFor("wing", [
      { type: "kite", size: "9m" },
      { type: "wing", size: "6m" },
    ]);
    expect(r.threshold).toBe(8);
  });
});
