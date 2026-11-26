import { describe, expect, it } from "vitest";
import { SECURITY_HEADERS } from "./security-headers";

const header = (key: string) =>
  SECURITY_HEADERS.find((h) => h.key.toLowerCase() === key.toLowerCase())?.value;

describe("security headers", () => {
  it("forbids framing by other origins", () => {
    expect(header("X-Frame-Options")).toBe("SAMEORIGIN");
    expect(header("Content-Security-Policy")).toContain("frame-ancestors 'self'");
  });

  it("does not restrict script, style, image or connect sources", () => {
    // A partial allowlist here would break fonts, Sentry and ad tags.
    expect(header("Content-Security-Policy")).not.toMatch(
      /(default|script|style|img|connect|font)-src/,
    );
  });

  it("disables MIME sniffing and trims cross-site referrers", () => {
    expect(header("X-Content-Type-Options")).toBe("nosniff");
    expect(header("Referrer-Policy")).toBe("strict-origin-when-cross-origin");
  });

  it("keeps geolocation available to the app itself", () => {
    expect(header("Permissions-Policy")).toContain("geolocation=(self)");
  });

  it("has no duplicate header names", () => {
    const keys = SECURITY_HEADERS.map((h) => h.key.toLowerCase());
    expect(new Set(keys).size).toBe(keys.length);
  });
});
