import { describe, it, expect } from "vitest";
import {
  windSignalPct,
  pickWindiestWindow,
  pickBestRoiWindow,
  resolveDealWindow,
} from "./deal-window-resolver";
import type { DestCandidateWindow } from "./candidate-windows";

const w = (depart: string, hoursPerDay: number): DestCandidateWindow => ({
  depart,
  returnDate: depart.replace(/-08$/, "-15"),
  hoursPerDay,
});

describe("windSignalPct", () => {
  it("prefers the live forecast when present", () => {
    expect(windSignalPct(72, 3)).toBe(72);
    expect(windSignalPct(0, 8)).toBe(0);
  });

  it("scales climatology hours to 0-100, capped", () => {
    expect(windSignalPct(null, 5)).toBe(50);
    expect(windSignalPct(null, 12)).toBe(100);
  });
});

describe("pickWindiestWindow", () => {
  it("picks by live signal when the forecast covers a window", () => {
    const cands = [w("2026-08-08", 8), w("2026-08-22", 4)];
    // Live says the climatology-weaker window is actually windier.
    const best = pickWindiestWindow(cands, (c) =>
      c.depart === "2026-08-22" ? 90 : 40,
    );
    expect(best?.depart).toBe("2026-08-22");
  });

  it("falls back to climatology beyond the horizon and to null on empty", () => {
    const cands = [w("2026-08-08", 4), w("2026-08-22", 9)];
    expect(pickWindiestWindow(cands, () => null)?.depart).toBe("2026-08-22");
    expect(pickWindiestWindow([], () => null)).toBeNull();
  });
});

describe("pickBestRoiWindow", () => {
  const cands = [w("2026-08-08", 8), w("2026-08-15", 8), w("2026-08-22", 8)];

  it("returns null until any candidate is priced", () => {
    expect(pickBestRoiWindow(cands, () => null, () => null)).toBeNull();
  });

  it("maximizes windPct per dollar", () => {
    const prices = new Map([
      ["2026-08-08", 400],
      ["2026-08-22", 300],
    ]);
    const live = new Map([
      ["2026-08-08", 90], // 0.225 roi
      ["2026-08-22", 60], // 0.2 roi
    ]);
    const best = pickBestRoiWindow(
      cands,
      (win) => prices.get(win.depart) ?? null,
      (c) => live.get(c.depart) ?? null,
    );
    expect(best?.depart).toBe("2026-08-08");
  });

  it("breaks ROI ties (flat climatology wind) toward the cheaper day", () => {
    // No live forecast → identical windPct for every candidate → tie → the
    // cheapest priced day must win. This is the "best prices with the
    // windiest days" contract.
    const prices = new Map([
      ["2026-08-08", 450],
      ["2026-08-15", 280],
      ["2026-08-22", 310],
    ]);
    const best = pickBestRoiWindow(
      cands,
      (win) => prices.get(win.depart) ?? null,
      () => null,
    );
    // hoursPerDay identical → windPct identical → ROI already favors the
    // cheapest, and the explicit tie-break keeps it there.
    expect(best?.depart).toBe("2026-08-15");
  });

  it("skips unpriced and non-positive amounts", () => {
    const prices = new Map([
      ["2026-08-08", 0],
      ["2026-08-15", NaN],
      ["2026-08-22", 500],
    ]);
    const best = pickBestRoiWindow(
      cands,
      (win) => prices.get(win.depart) ?? null,
      () => null,
    );
    expect(best?.depart).toBe("2026-08-22");
  });
});

describe("resolveDealWindow", () => {
  const fallback = { depart: "2026-08-15", returnDate: "2026-08-22" };
  const bestWin = { depart: "2026-09-05", returnDate: "2026-09-12" };
  const starWin = { depart: "2026-09-12", returnDate: "2026-09-19" };
  const cands = [w("2026-10-08", 6)];

  it("walks the 4-tier chain in order", () => {
    const full = {
      best: new Map([["d1", bestWin]]),
      starred: new Map([["d1", starWin]]),
      candidates: new Map([["d1", cands]]),
      fallback,
    };
    expect(resolveDealWindow("d1", full)).toEqual(bestWin);
    expect(resolveDealWindow("d1", { ...full, best: new Map() })).toEqual(starWin);
    expect(
      resolveDealWindow("d1", { ...full, best: new Map(), starred: new Map() }),
    ).toEqual({ depart: cands[0].depart, returnDate: cands[0].returnDate });
    expect(
      resolveDealWindow("d1", {
        best: new Map(),
        starred: new Map(),
        candidates: new Map(),
        fallback,
      }),
    ).toEqual(fallback);
  });
});
