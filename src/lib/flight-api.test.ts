import { describe, it, expect, beforeEach, afterEach } from "vitest";
import {
  buildSkyscannerUrl,
  noResultsCacheTtlMs,
  parseDurationToMinutes,
  shouldCompareSplitFare,
  sliceStops,
  sliceEndpoints,
} from "./flight-api";

describe("buildSkyscannerUrl", () => {
  const env = process.env;

  beforeEach(() => {
    process.env = { ...env };
    delete process.env.NEXT_PUBLIC_SKYSCANNER_MEDIA_PARTNER_ID;
  });

  afterEach(() => {
    process.env = env;
  });

  it("builds a round-trip path on the origin market domain without a nonstop flag by default", () => {
    const url = buildSkyscannerUrl("YUL", "SVD", "2026-09-01", "2026-09-08");
    expect(url).toContain(
      "https://www.skyscanner.ca/transport/flights/yul/svd/260901/260908/",
    );
    expect(url).toContain("market=CA");
    expect(url).toContain("currency=CAD");
    expect(url).not.toContain("preferdirects");
  });

  it("builds a one-way path without a nonstop flag", () => {
    const url = buildSkyscannerUrl("YUL", "SVD", "2026-09-01", undefined);
    expect(url).toContain(
      "https://www.skyscanner.ca/transport/flights/yul/svd/260901/",
    );
    expect(url).not.toContain("preferdirects");
  });

  it("appends preferdirects=true on a round-trip when nonstopOnly is set", () => {
    const url = buildSkyscannerUrl("YUL", "SVD", "2026-09-01", "2026-09-08", true);
    expect(url).toContain(
      "https://www.skyscanner.ca/transport/flights/yul/svd/260901/260908/",
    );
    expect(url).toContain("preferdirects=true");
  });

  it("appends preferdirects=true on a one-way when nonstopOnly is set", () => {
    const url = buildSkyscannerUrl("YUL", "SVD", "2026-09-01", undefined, true);
    expect(url).toContain(
      "https://www.skyscanner.ca/transport/flights/yul/svd/260901/",
    );
    expect(url).toContain("preferdirects=true");
  });

  it("does not append the flag when nonstopOnly is false", () => {
    const url = buildSkyscannerUrl("YUL", "SVD", "2026-09-01", "2026-09-08", false);
    expect(url).not.toContain("preferdirects");
  });
});

describe("sliceStops", () => {
  it("returns undefined for an undefined slice", () => {
    expect(sliceStops(undefined)).toBeUndefined();
  });

  it("returns undefined for a slice with no segments", () => {
    expect(sliceStops({})).toBeUndefined();
    expect(sliceStops({ segments: [] })).toBeUndefined();
  });

  it("counts a nonstop (1 segment) as 0 stops", () => {
    expect(sliceStops({ segments: [{}] })).toBe(0);
  });

  it("counts a 2-segment slice as 1 stop", () => {
    expect(sliceStops({ segments: [{}, {}] })).toBe(1);
  });

  it("counts a 3-segment slice as 2 stops", () => {
    expect(sliceStops({ segments: [{}, {}, {}] })).toBe(2);
  });
});

describe("sliceEndpoints", () => {
  it("returns undefined depart/arrival for an undefined slice", () => {
    expect(sliceEndpoints(undefined)).toEqual({ departTime: undefined, arrivalTime: undefined });
  });

  it("returns undefined depart/arrival for a slice with no segments", () => {
    expect(sliceEndpoints({ segments: [] })).toEqual({ departTime: undefined, arrivalTime: undefined });
  });

  it("takes depart from the first segment and arrival from the only segment on a nonstop", () => {
    const slice = { segments: [{ departing_at: "2026-09-01T16:16:00Z", arriving_at: "2026-09-01T22:37:00Z" }] };
    expect(sliceEndpoints(slice)).toEqual({
      departTime: "2026-09-01T16:16:00Z",
      arrivalTime: "2026-09-01T22:37:00Z",
    });
  });

  it("takes depart from the FIRST segment and arrival from the LAST segment on a connection — not the layover", () => {
    const slice = {
      segments: [
        { departing_at: "2026-09-01T16:16:00Z", arriving_at: "2026-09-01T20:21:00Z" }, // YUL -> PHL (layover)
        { departing_at: "2026-09-01T21:05:00Z", arriving_at: "2026-09-01T22:37:00Z" }, // PHL -> BZE (final)
      ],
    };
    expect(sliceEndpoints(slice)).toEqual({
      departTime: "2026-09-01T16:16:00Z",
      arrivalTime: "2026-09-01T22:37:00Z",
    });
  });
});

describe("noResultsCacheTtlMs", () => {
  const now = new Date("2026-07-16T12:00:00Z").getTime();

  it("rechecks a near-term regional route after ten minutes", () => {
    expect(noResultsCacheTtlMs("2026-07-20", now)).toBe(10 * 60 * 1000);
  });

  it("retains the provider-saving TTL for far-future empty inventory", () => {
    expect(noResultsCacheTtlMs("2026-09-20", now)).toBe(24 * 60 * 60 * 1000);
  });
});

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

describe("shouldCompareSplitFare", () => {
  it("keeps the fast path to one request for ordinary sparse quotes", () => {
    expect(
      shouldCompareSplitFare({
        returnDate: "2026-09-08",
        rtCount: 3,
        roundTripAmount: 1400,
        baselineAmount: 1000,
        fast: true,
      }),
    ).toBe(false);
  });

  it("checks a high sparse round-trip quote against separate one-way fares", () => {
    expect(
      shouldCompareSplitFare({
        returnDate: "2026-09-08",
        rtCount: 3,
        roundTripAmount: 5000,
        baselineAmount: 800,
        fast: true,
      }),
    ).toBe(true);
  });
});
