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

  it("estimated hours always come with the mean-knots source and are plausible", () => {
    for (const s of KITE_SPOTS.filter((x) => x.climatologyEstimated)) {
      expect(s.meanWindKtsByMonth, s.id).toHaveLength(12);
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

describe("estimated hours calibration", () => {
  // Measured spots = 10-yr ERA5 hours + mean knots, not flagged estimated.
  it("matches measured medians within 0.5 h per knot bin with enough samples", async () => {
    const { estimateKiteableHours } = await import("../../scripts/lib/kts-to-hours.mjs");
    const bins = new Map<number, { measured: number[]; est: number[] }>();
    for (const s of KITE_SPOTS) {
      if (s.climatologyEstimated || !s.meanWindKtsByMonth || !s.kiteableHoursByMonth) continue;
      s.meanWindKtsByMonth.forEach((kts, m) => {
        const b = Math.round(kts);
        const e = bins.get(b) ?? { measured: [], est: [] };
        e.measured.push(s.kiteableHoursByMonth![m]);
        e.est.push(estimateKiteableHours(kts, s.lat, m));
        bins.set(b, e);
      });
    }
    const median = (a: number[]) => [...a].sort((x, y) => x - y)[Math.floor((a.length - 1) / 2)];
    let checked = 0;
    for (const [b, { measured, est }] of bins) {
      if (measured.length < 30) continue;
      checked++;
      expect(Math.abs(median(est) - median(measured)), `${b} kt bin`).toBeLessThanOrEqual(0.5);
    }
    expect(checked).toBeGreaterThanOrEqual(6);
  });
});
