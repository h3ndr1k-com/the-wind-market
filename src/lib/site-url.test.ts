import { afterEach, describe, expect, it, vi } from "vitest";
import { canonicalizeSiteUrl } from "./site-url";

describe("canonicalizeSiteUrl", () => {
  it("maps production apex to www (Vercel apex → www redirect)", () => {
    expect(canonicalizeSiteUrl("https://thewindmarket.com")).toBe(
      "https://www.thewindmarket.com",
    );
    expect(canonicalizeSiteUrl("https://thewindmarket.com/")).toBe(
      "https://www.thewindmarket.com",
    );
  });

  it("leaves www and non-production hosts alone", () => {
    expect(canonicalizeSiteUrl("https://www.thewindmarket.com")).toBe(
      "https://www.thewindmarket.com",
    );
    expect(canonicalizeSiteUrl("http://localhost:3000")).toBe(
      "http://localhost:3000",
    );
    expect(canonicalizeSiteUrl("https://kite-app-git-foo.vercel.app")).toBe(
      "https://kite-app-git-foo.vercel.app",
    );
  });
});

describe("getSiteUrl", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  it("defaults to www when NEXT_PUBLIC_SITE_URL is unset", async () => {
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "");
    vi.resetModules();
    const { getSiteUrl } = await import("./site-url");
    expect(getSiteUrl()).toBe("https://www.thewindmarket.com");
  });

  it("rewrites an apex env value to www", async () => {
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://thewindmarket.com");
    vi.resetModules();
    const { getSiteUrl } = await import("./site-url");
    expect(getSiteUrl()).toBe("https://www.thewindmarket.com");
  });
});
