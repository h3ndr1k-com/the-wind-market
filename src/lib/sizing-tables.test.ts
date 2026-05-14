import { describe, it, expect } from "vitest";
import {
  recommend,
  snapWeight,
  snapWind,
  windBandFor,
  applySkillAdjustment,
  wingBoardVolumeL,
  windsurfBoardVolumeL,
} from "./sizing-tables";

describe("sizing-tables", () => {
  // Reference sanity checks from the spec — pinned to known rider/wind
  // pairs each sport's instructor community agrees on. If any of these
  // shift, the table itself is wrong, not the test.
  describe("recommend() reference cases", () => {
    it("70kg kiter at 20kt → 9-10m kite (the canonical 'main kite' setup)", () => {
      const { size } = recommend("kite", 70, 20);
      // 75kg bucket × 20kt column high-end = 9m
      expect(size).toBeGreaterThanOrEqual(8);
      expect(size).toBeLessThanOrEqual(10);
    });

    it("70kg winger at 18kt → ~5.0m wing (matches Duotone Unit 5.0m rated 10-25kt)", () => {
      const { size } = recommend("wing", 70, 18);
      expect(size).toBeGreaterThanOrEqual(4.5);
      expect(size).toBeLessThanOrEqual(5.5);
    });

    it("75kg windsurfer at 18kt → ~6.5m sail (canonical freeride first-big-sail)", () => {
      const { size } = recommend("windsurf", 75, 18);
      expect(size).toBeGreaterThanOrEqual(6.0);
      expect(size).toBeLessThanOrEqual(7.0);
    });
  });

  describe("guards against the old bug (oversized recommendations)", () => {
    it("heavy rider (95kg) at low wind (12kt) wing → ≤7m, not 9m+", () => {
      // Old quiver-recommendation.tsx had: 7m × 95/70 = 9.5m. Wings cap ~7m.
      const { size } = recommend("wing", 95, 12);
      expect(size).toBeLessThanOrEqual(7);
    });

    it("heavy rider (105kg) at low wind (12kt) windsurf → ≤9m, not 11m+", () => {
      const { size } = recommend("windsurf", 105, 12);
      expect(size).toBeLessThanOrEqual(9);
    });

    it("light rider (55kg) at strong wind (28kt) kite → ≤7m, not micro-tiny", () => {
      const { size } = recommend("kite", 55, 28);
      expect(size).toBeGreaterThan(3);
      expect(size).toBeLessThanOrEqual(7);
    });
  });

  describe("skill adjustments", () => {
    it("kite: beginner adds 1m, advanced subtracts 0.5m", () => {
      const baseline = recommend("kite", 75, 18, "intermediate").size;
      const beginner = recommend("kite", 75, 18, "beginner").size;
      const advanced = recommend("kite", 75, 18, "advanced").size;
      expect(beginner).toBeCloseTo(baseline + 1.0, 1);
      expect(advanced).toBeCloseTo(baseline - 0.5, 1);
    });

    it("wing: beginner adds 0.5m, advanced subtracts 0.5m", () => {
      const baseline = recommend("wing", 75, 18, "intermediate").size;
      const beginner = recommend("wing", 75, 18, "beginner").size;
      const advanced = recommend("wing", 75, 18, "advanced").size;
      expect(beginner).toBeCloseTo(baseline + 0.5, 1);
      expect(advanced).toBeCloseTo(baseline - 0.5, 1);
    });

    it("windsurf: beginner capped at 5.5m (skill, not power, is the limiter)", () => {
      // Even at 12kt where intermediate gets 6.5m, beginner caps at 5.5m
      const beginner = recommend("windsurf", 75, 12, "beginner").size;
      expect(beginner).toBeLessThanOrEqual(5.5);
    });
  });

  describe("snap helpers", () => {
    it("snapWeight rounds to the nearest bucket", () => {
      expect(snapWeight(50)).toBe(55);
      expect(snapWeight(70)).toBe(75); // ties resolve to the lower bucket due to walk-direction
      expect(snapWeight(82)).toBe(85);
      expect(snapWeight(120)).toBe(105);
    });

    it("snapWind walks down to the nearest column", () => {
      expect(snapWind(10)).toBe(12);
      expect(snapWind(13)).toBe(12);
      expect(snapWind(17)).toBe(16);
      expect(snapWind(21)).toBe(20);
      expect(snapWind(35)).toBe(30);
    });

    it("windBandFor returns the right label", () => {
      expect(windBandFor(8).label).toBe("Sub-planing");
      expect(windBandFor(14).label).toBe("Light");
      expect(windBandFor(22).label).toBe("Medium");
      expect(windBandFor(33).label).toBe("Very strong");
    });
  });

  describe("volume helpers", () => {
    it("wingBoardVolumeL scales by skill (beginner > intermediate > advanced)", () => {
      expect(wingBoardVolumeL(75, "beginner")).toBeGreaterThan(
        wingBoardVolumeL(75, "intermediate"),
      );
      expect(wingBoardVolumeL(75, "intermediate")).toBeGreaterThan(
        wingBoardVolumeL(75, "advanced"),
      );
    });

    it("windsurfBoardVolumeL keeps beginners on stable boards (>150L for 75kg)", () => {
      expect(windsurfBoardVolumeL(75, "beginner")).toBeGreaterThanOrEqual(150);
    });
  });

  describe("applySkillAdjustment", () => {
    it("is idempotent for intermediate (no adjustment)", () => {
      expect(applySkillAdjustment(5.0, "intermediate", "wing")).toBe(5.0);
      expect(applySkillAdjustment(10, "intermediate", "kite")).toBe(10);
    });
  });
});
