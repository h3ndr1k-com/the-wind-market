import { describe, it, expect } from "vitest";
import { KITE_SPOTS } from "./spots-data";
import { isClimatologyKiteable, isPlausibleKiteableHours } from "./scoring";
import { regionForCountry } from "./regions";

// Guards the 2026-11 repair: ERA5 mean KNOTS had been written into
// kiteableHoursByMonth (hours/day ≥ 15 kt), so the plausibility gate threw
// out the windiest months and fixed-date searches past the 14-day forecast
// showed "No wind data available" (e.g. Central America in January).

describe("spot climatology data", () => {
  it("never stores knots in kiteableHoursByMonth (no value above the 10 h window)", () => {
    const bad = KITE_SPOTS.filter((s) => s.kiteableHoursByMonth?.some((h) => h > 10)).map(
      (s) => s.id,
    );
    expect(bad).toEqual([]);
  });

  it("estimated hours are plausible (and any mean-knots source is complete)", () => {
    for (const s of KITE_SPOTS.filter((x) => x.climatologyEstimated)) {
      if (s.meanWindKtsByMonth) expect(s.meanWindKtsByMonth, s.id).toHaveLength(12);
      s.kiteableHoursByMonth!.forEach((h, m) => {
        if (h > 0) expect(isPlausibleKiteableHours(h, s.lat, m), `${s.id} m${m}`).toBe(true);
      });
    }
  });

  it("Central America trade-wind spots are kiteable in January", () => {
    const ca = KITE_SPOTS.filter((s) => regionForCountry(s.country) === "Central America");
    const january = ca.filter((s) => isClimatologyKiteable(s, 0, 2, false)).map((s) => s.id);
    for (const id of ["popoyo", "bahia-salinas", "isla-de-ometepe"]) {
      expect(january).toContain(id);
    }
  });
});

describe("historical hours count the 12 kt riding threshold", () => {
  it("every spot with hours is on the 12 kt scale", () => {
    const old = KITE_SPOTS.filter(
      (s) => s.kiteableHoursByMonth && s.climatologyThresholdKts !== 12,
    ).map((s) => s.id);
    expect(old).toEqual([]);
  });
});

describe("estimated hours calibration", () => {
  // Median measured hours/day ≥ 15 kt per 1-kt bin of mean daytime wind, over
  // the measured (10-yr ERA5, not estimated) spots on main on 2026-11-26 —
  // the sample KTS_TO_HOURS_CURVE was fitted to; bins with ≥ 30 samples only.
  // Frozen on purpose: every climatology refresh adds measured spots and moves
  // the live medians, which says nothing about whether the curve code broke.
  // Refit the curve (and this table) once the refresh has covered the catalog.
  const FIT_MEDIANS: Record<number, number> = {
    4: 0, 5: 0.02, 6: 0.12, 7: 0.33, 8: 0.56, 9: 0.97, 10: 1.51, 11: 2.15, 12: 2.84, 13: 3.75,
  };

  it("matches the fit-sample medians within 0.5 h per knot bin", async () => {
    const { estimateKiteableHours15 } = await import("./kts-to-hours");
    for (const [kts, measured] of Object.entries(FIT_MEDIANS)) {
      // Low latitude, January: the daylight cap does not bind at these speeds.
      const est = estimateKiteableHours15(Number(kts), 15, 0);
      expect(Math.abs(est - measured), `${kts} kt bin`).toBeLessThanOrEqual(0.5);
    }
  });
});
