import { describe, it, expect } from "vitest";
import { parseDurationToMinutes } from "./flight-api";

describe("parseDurationToMinutes", () => {
  it("parses sub-24-hour ISO durations", () => {
    expect(parseDurationToMinutes("PT13H45M")).toBe(13 * 60 + 45);
    expect(parseDurationToMinutes("PT2H")).toBe(120);
    expect(parseDurationToMinutes("PT45M")).toBe(45);
  });

  it("parses the day part for legs 24 hours or longer", () => {
    expect(parseDurationToMinutes("P1DT2H30M")).toBe(26 * 60 + 30);
    expect(parseDurationToMinutes("P2DT4H")).toBe(52 * 60);
    expect(parseDurationToMinutes("P1D")).toBe(24 * 60);
  });

  it("returns undefined for missing or malformed input", () => {
    expect(parseDurationToMinutes(undefined)).toBeUndefined();
    expect(parseDurationToMinutes("")).toBeUndefined();
    expect(parseDurationToMinutes("P")).toBeUndefined();
    expect(parseDurationToMinutes("PT")).toBeUndefined();
  });
});
