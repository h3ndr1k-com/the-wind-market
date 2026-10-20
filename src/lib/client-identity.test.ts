import { afterEach, describe, expect, it, vi } from "vitest";
import { trustedClientIdentity } from "./client-identity";

function req(headers: Record<string, string>): Request {
  return new Request("https://example.test/api/search", { headers });
}

describe("trustedClientIdentity", () => {
  afterEach(() => vi.unstubAllEnvs());
  it("does not trust proxy headers outside Vercel", () => {
    vi.stubEnv("VERCEL", "");
    expect(trustedClientIdentity(req({ "x-real-ip": "1.2.3.4", "x-vercel-forwarded-for": "5.6.7.8" })).trusted).toBe(false);
  });
  it("prefers an authenticated user id over network headers", () => {
    const id = trustedClientIdentity(
      req({
        "x-forwarded-for": "1.1.1.1",
        "x-real-ip": "2.2.2.2",
        "x-vercel-forwarded-for": "3.3.3.3",
      }),
      "user-123",
    );
    expect(id).toEqual({ key: "user:user-123", trusted: true });
  });

  it("uses Vercel platform IP headers, not spoofable X-Forwarded-For", () => {
    vi.stubEnv("VERCEL", "1");
    const spoofed = trustedClientIdentity(
      req({ "x-forwarded-for": "9.9.9.9" }),
    );
    expect(spoofed).toEqual({ key: "untrusted", trusted: false });

    const vercel = trustedClientIdentity(
      req({
        "x-forwarded-for": "9.9.9.9",
        "x-vercel-forwarded-for": "8.8.8.8",
      }),
    );
    expect(vercel).toEqual({ key: "ip:8.8.8.8", trusted: true });

    const realIp = trustedClientIdentity(req({ "x-real-ip": "7.7.7.7" }));
    expect(realIp).toEqual({ key: "ip:7.7.7.7", trusted: true });
  });
});
