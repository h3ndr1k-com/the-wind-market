import { describe, it, expect, beforeEach, afterEach } from "vitest";
import {
  buildBookingUrl,
  buildGoogleFlightsUrl,
  buildSkyscannerSearchUrl,
  buildSkyscannerUrl,
  isAllowedBookingUrl,
  marketForOrigin,
  ALLOWED_BOOKING_DOMAINS,
} from "./booking-links";

describe("marketForOrigin", () => {
  it("maps YUL to skyscanner.ca / CA / en-CA / CAD", () => {
    expect(marketForOrigin("YUL")).toEqual({
      host: "www.skyscanner.ca",
      market: "CA",
      locale: "en-CA",
      currency: "CAD",
    });
  });

  it("maps BER to skyscanner.de / DE / EUR", () => {
    expect(marketForOrigin("BER")).toEqual({
      host: "www.skyscanner.de",
      market: "DE",
      locale: "de-DE",
      currency: "EUR",
    });
  });

  it("maps JFK to skyscanner.com / US / USD", () => {
    expect(marketForOrigin("JFK")).toEqual({
      host: "www.skyscanner.com",
      market: "US",
      locale: "en-US",
      currency: "USD",
    });
  });

  it("maps LHR to skyscanner.net / UK / GBP", () => {
    expect(marketForOrigin("LHR")).toEqual({
      host: "www.skyscanner.net",
      market: "UK",
      locale: "en-GB",
      currency: "GBP",
    });
  });
});

describe("buildBookingUrl", () => {
  const env = process.env;

  beforeEach(() => {
    process.env = { ...env };
    delete process.env.NEXT_PUBLIC_SKYSCANNER_MEDIA_PARTNER_ID;
  });

  afterEach(() => {
    process.env = env;
  });

  it("builds a YUL round-trip on skyscanner.ca with CAD market params", () => {
    const url = buildBookingUrl({
      origin: "YUL",
      destination: "BDS",
      depart: "2026-10-27",
      returnDate: "2026-11-03",
    });
    expect(url).toMatch(/^https:\/\/www\.skyscanner\.ca\/transport\/flights\/yul\/bds\/261027\/261103\/\?/);
    expect(url).toContain("market=CA");
    expect(url).toContain("locale=en-CA");
    expect(url).toContain("currency=CAD");
    expect(url).not.toContain("preferdirects");
  });

  it("builds a one-way path with market params", () => {
    const url = buildBookingUrl({
      origin: "YUL",
      destination: "SVD",
      depart: "2026-09-01",
    });
    expect(url).toContain("https://www.skyscanner.ca/transport/flights/yul/svd/260901/");
    expect(url).toContain("currency=CAD");
  });

  it("appends preferdirects when maxStops is 0", () => {
    const url = buildBookingUrl({
      origin: "YUL",
      destination: "SVD",
      depart: "2026-09-01",
      returnDate: "2026-09-08",
      maxStops: 0,
    });
    expect(url).toContain("preferdirects=true");
  });

  it("uses Berlin market (.de / EUR) for BER origin", () => {
    const url = buildBookingUrl({
      origin: "BER",
      destination: "TFS",
      depart: "2026-06-01",
      returnDate: "2026-06-08",
    });
    expect(url).toContain("https://www.skyscanner.de/transport/flights/ber/tfs/");
    expect(url).toContain("market=DE");
    expect(url).toContain("currency=EUR");
  });

  it("uses referral day-view when media partner id is set", () => {
    process.env.NEXT_PUBLIC_SKYSCANNER_MEDIA_PARTNER_ID = "1234567";
    const url = buildBookingUrl({
      origin: "YUL",
      destination: "SVD",
      depart: "2026-11-01",
      returnDate: "2026-11-08",
    });
    expect(url).toContain("https://www.skyscanner.ca/g/referrals/v1/flights/day-view/");
    const parsed = new URL(url);
    expect(parsed.searchParams.get("mediaPartnerId")).toBe("1234567");
    expect(parsed.searchParams.get("origin")).toBe("yul");
    expect(parsed.searchParams.get("destination")).toBe("svd");
    expect(parsed.searchParams.get("outboundDate")).toBe("2026-11-01");
    expect(parsed.searchParams.get("inboundDate")).toBe("2026-11-08");
    expect(parsed.searchParams.get("market")).toBe("CA");
    expect(parsed.searchParams.get("locale")).toBe("en-CA");
    expect(parsed.searchParams.get("currency")).toBe("CAD");
  });

  it("buildSkyscannerUrl wrapper matches buildBookingUrl for nonstop", () => {
    expect(
      buildSkyscannerUrl("YUL", "SVD", "2026-09-01", "2026-09-08", true),
    ).toBe(
      buildBookingUrl({
        origin: "YUL",
        destination: "SVD",
        depart: "2026-09-01",
        returnDate: "2026-09-08",
        maxStops: 0,
      }),
    );
  });
});

describe("buildGoogleFlightsUrl", () => {
  it("builds Hendrik-verified query shape with CAD and en-CA", () => {
    const url = buildGoogleFlightsUrl({
      origin: "YUL",
      destination: "BDS",
      depart: "2026-10-27",
      returnDate: "2026-11-03",
    });
    expect(url.startsWith("https://www.google.com/travel/flights?")).toBe(true);
    const parsed = new URL(url);
    expect(parsed.searchParams.get("q")).toBe(
      "Flights from YUL to BDS on 2026-10-27 through 2026-11-03",
    );
    expect(parsed.searchParams.get("curr")).toBe("CAD");
    expect(parsed.searchParams.get("hl")).toBe("en-CA");
  });

  it("omits through clause on one-way", () => {
    const url = buildGoogleFlightsUrl({
      origin: "YUL",
      destination: "BDS",
      depart: "2026-10-27",
    });
    expect(new URL(url).searchParams.get("q")).toBe(
      "Flights from YUL to BDS on 2026-10-27",
    );
  });
});

describe("buildSkyscannerSearchUrl", () => {
  it("avoids deprecated flights-to path and stamps market params", () => {
    const url = buildSkyscannerSearchUrl("LPA");
    expect(url).toContain("/transport/flights/lpa/");
    expect(url).not.toContain("flights-to");
  });
});

describe("isAllowedBookingUrl", () => {
  it("allows skyscanner.ca and Google Flights", () => {
    expect(
      isAllowedBookingUrl(
        "https://www.skyscanner.ca/transport/flights/yul/bds/261027/261103/?market=CA",
      ),
    ).toBe(true);
    expect(
      isAllowedBookingUrl(
        "https://www.google.com/travel/flights?q=Flights%20from%20YUL",
      ),
    ).toBe(true);
  });

  it("rejects unknown hosts", () => {
    expect(isAllowedBookingUrl("https://evil.example/phish")).toBe(false);
    expect(isAllowedBookingUrl(null)).toBe(false);
  });

  it("lists google flights among allowed domains", () => {
    expect(
      ALLOWED_BOOKING_DOMAINS.some((d) =>
        d.startsWith("https://www.google.com/travel/flights"),
      ),
    ).toBe(true);
  });
});
