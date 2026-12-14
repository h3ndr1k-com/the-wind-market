import { describe, it, expect, beforeEach, afterEach } from "vitest";
import {
  buildSkyscannerSearchUrl,
  buildSkyscannerUrl,
  buildTrendingFlightUrl,
} from "./affiliate-links";

describe("buildTrendingFlightUrl", () => {
  const env = process.env;

  beforeEach(() => {
    process.env = { ...env };
    delete process.env.NEXT_PUBLIC_SKYSCANNER_MEDIA_PARTNER_ID;
  });

  afterEach(() => {
    process.env = env;
  });

  it("builds a routed Skyscanner URL when origin is known", () => {
    const url = buildTrendingFlightUrl({
      origin: "YUL",
      destination: "SVD",
      depart: "2026-11-01",
      returnDate: "2026-11-08",
    });
    expect(url).toBe(
      buildSkyscannerUrl("YUL", "SVD", "2026-11-01", "2026-11-08"),
    );
    expect(url).toContain("skyscanner.ca");
    expect(url).toContain("currency=CAD");
  });

  it.each([undefined, "2027-01-02"])("keeps incomplete round trips undated (%s)", (depart) => {
    const url = buildTrendingFlightUrl({ origin: "YUL", destination: "SVD", depart });
    expect(new URL(url).pathname).toBe("/transport/flights/yul/svd/");
  });

  it("falls back to destination hub when origin is missing", () => {
    const url = buildTrendingFlightUrl({ destination: "SVD" });
    expect(url).toContain("/transport/flights/svd/");
    expect(url).not.toContain("flights-to");
  });

  it("buildSkyscannerSearchUrl avoids deprecated flights-to path", () => {
    expect(buildSkyscannerSearchUrl("LPA")).toContain(
      "/transport/flights/lpa/",
    );
    expect(buildSkyscannerSearchUrl("LPA")).not.toContain("flights-to");
  });

  it("uses Skyscanner referrals API when media partner id is set", () => {
    process.env.NEXT_PUBLIC_SKYSCANNER_MEDIA_PARTNER_ID = "1234567";
    const url = buildTrendingFlightUrl({
      origin: "YUL",
      destination: "SVD",
      depart: "2026-11-01",
      returnDate: "2026-11-08",
    });
    expect(url).toContain("/g/referrals/v1/flights/day-view/");
    expect(url).toContain("mediaPartnerId=1234567");
    expect(url).toContain("origin=yul");
    expect(url).toContain("destination=svd");
    expect(url).toContain("market=CA");
    expect(url).toContain("currency=CAD");
  });
});
