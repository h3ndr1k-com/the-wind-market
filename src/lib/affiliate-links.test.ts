import { describe, expect, it } from "vitest";
import { isAllowedBookingUrl, wrapTravelpayoutsLink } from "./affiliate-links";

describe("isAllowedBookingUrl", () => {
  it("accepts our affiliate partners over https", () => {
    expect(isAllowedBookingUrl("https://www.skyscanner.net/transport/flights/dub/dxb/260815/")).toBe(true);
    expect(isAllowedBookingUrl("https://www.aviasales.com/searches/123?marker=abc")).toBe(true);
  });

  it("rejects hosts that merely start with an allowed one", () => {
    expect(isAllowedBookingUrl("https://www.aviasales.com.evil.test/phish")).toBe(false);
    expect(isAllowedBookingUrl("https://www.skyscanner.net.evil.test/")).toBe(false);
  });

  it("rejects userinfo smuggling, where the real host follows the @", () => {
    expect(isAllowedBookingUrl("https://www.aviasales.com@evil.test/phish")).toBe(false);
    expect(isAllowedBookingUrl("https://www.skyscanner.net:x@evil.test/")).toBe(false);
  });

  it("rejects non-https schemes and unparseable or empty values", () => {
    expect(isAllowedBookingUrl("http://www.aviasales.com/searches/123")).toBe(false);
    expect(isAllowedBookingUrl("javascript:alert(1)")).toBe(false);
    expect(isAllowedBookingUrl("not a url")).toBe(false);
    expect(isAllowedBookingUrl("")).toBe(false);
    expect(isAllowedBookingUrl(null)).toBe(false);
  });
});

// Every non-empty output must pass isAllowedBookingUrl — a wrapped link that
// fails the render-time check is a price with no Book CTA (silent dead end).
describe("wrapTravelpayoutsLink", () => {
  it("resolves relative TP paths onto the canonical aviasales host", () => {
    const out = wrapTravelpayoutsLink("/searches/123?t=abc");
    expect(out.startsWith("https://www.aviasales.com/searches/123")).toBe(true);
    expect(isAllowedBookingUrl(out)).toBe(true);
  });

  it("re-roots absolute aviasales links (regional shards) onto the allowed host", () => {
    for (const abs of [
      "https://aviasales.com/searches/123?t=abc",
      "https://search.aviasales.com/searches/123?t=abc",
      "https://www.aviasales.com/searches/123?t=abc",
      "https://www.aviasales.ru/searches/123?t=abc",
      "HTTPS://search.aviasales.com/searches/123?t=abc",
      "//search.aviasales.com/searches/123?t=abc",
      "http://aviasales.com/searches/123?t=abc",
    ]) {
      const out = wrapTravelpayoutsLink(abs);
      expect(out.startsWith("https://www.aviasales.com/searches/123")).toBe(true);
      expect(isAllowedBookingUrl(out)).toBe(true);
    }
  });

  it("rejects absolute links on foreign hosts instead of passing them through", () => {
    expect(wrapTravelpayoutsLink("https://tp.media/r?campaign=1")).toBe("");
    expect(wrapTravelpayoutsLink("https://evil.test/searches/123")).toBe("");
    expect(wrapTravelpayoutsLink("https://notaviasales.com/searches/123")).toBe("");
    expect(wrapTravelpayoutsLink("https://aviasales.com.evil.test/x")).toBe("");
  });

  it("returns empty for empty input", () => {
    expect(wrapTravelpayoutsLink("")).toBe("");
  });
});
