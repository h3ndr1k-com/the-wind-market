import { describe, expect, it } from "vitest";
import { createBetaSignupRateLimiter } from "./beta-signup-rate-limiter";

describe("beta signup rate limiter", () => {
  it("limits repeated submissions by normalized email", () => {
    const check = createBetaSignupRateLimiter({ perEmailLimit: 2 });

    expect(check("1.2.3.4", "Rider@example.com").allowed).toBe(true);
    expect(check("1.2.3.5", " rider@EXAMPLE.com ").allowed).toBe(true);
    expect(check("1.2.3.6", "rider@example.com")).toMatchObject({
      allowed: false,
      reason: "email",
    });
  });

  it("limits email spraying by IP", () => {
    const check = createBetaSignupRateLimiter({ perIpLimit: 2 });

    expect(check("1.2.3.4", "one@example.com").allowed).toBe(true);
    expect(check("1.2.3.4", "two@example.com").allowed).toBe(true);
    expect(check("1.2.3.4", "three@example.com")).toMatchObject({
      allowed: false,
      reason: "ip",
    });
  });

  it("opens a fresh bucket after the window expires", () => {
    let time = 1_000;
    const check = createBetaSignupRateLimiter({
      perEmailLimit: 1,
      windowMs: 5_000,
      now: () => time,
    });

    expect(check("unknown", "rider@example.com").allowed).toBe(true);
    expect(check("unknown", "rider@example.com").allowed).toBe(false);
    time += 5_000;
    expect(check("unknown", "rider@example.com").allowed).toBe(true);
  });
});
