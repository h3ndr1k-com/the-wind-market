import { describe, expect, it } from "vitest";
import {
  formatCardStopsLabel,
  formatStopsLabel,
  stopWord,
  worstStops,
} from "./flight-stops";

describe("stopWord", () => {
  it("singularizes one stop", () => {
    expect(stopWord(1)).toBe("1 stop");
  });

  it("pluralizes zero and two-plus", () => {
    expect(stopWord(0)).toBe("0 stops");
    expect(stopWord(2)).toBe("2 stops");
  });
});

describe("formatStopsLabel", () => {
  it("returns null when both legs are unknown", () => {
    expect(formatStopsLabel(undefined, undefined)).toBeNull();
  });

  it("labels nonstop one-way and nonstop round-trip as Nonstop", () => {
    expect(formatStopsLabel(0, undefined)).toBe("Nonstop");
    expect(formatStopsLabel(0, 0)).toBe("Nonstop");
  });

  it("uses plain stop count for one-way offers", () => {
    expect(formatStopsLabel(1, undefined)).toBe("1 stop");
    expect(formatStopsLabel(2, undefined)).toBe("2 stops");
  });

  it("spells mixed round-trip legs honestly", () => {
    expect(formatStopsLabel(0, 1)).toBe("Nonstop out · 1 stop return");
    expect(formatStopsLabel(1, 2)).toBe("1 stop out · 2 stops return");
    expect(formatStopsLabel(2, 0)).toBe("2 stops out · Nonstop return");
  });
});

describe("worstStops", () => {
  it("returns null when neither leg is known", () => {
    expect(worstStops(null, undefined)).toBeNull();
  });

  it("takes the worse leg", () => {
    expect(worstStops(0, 2)).toBe(2);
    expect(worstStops(1, undefined)).toBe(1);
  });
});

describe("formatCardStopsLabel", () => {
  it("uses the worse leg as Nonstop / 1 stop / 2 stops", () => {
    expect(formatCardStopsLabel(undefined, undefined)).toBeNull();
    expect(formatCardStopsLabel(0, 0)).toBe("Nonstop");
    expect(formatCardStopsLabel(0, 1)).toBe("1 stop");
    expect(formatCardStopsLabel(1, 2)).toBe("2 stops");
  });
});
