import { describe, expect, it } from "vitest";
import {
  isPublicRoute,
  shouldLoginRedirect,
  skipAuthLookup,
} from "./route-access";

describe("isPublicRoute", () => {
  it("allows discovery, legal, and SEO content including /guides", () => {
    expect(isPublicRoute("/")).toBe(true);
    expect(isPublicRoute("/spots/amwaj-yacht-club")).toBe(true);
    expect(isPublicRoute("/guides")).toBe(true);
    expect(isPublicRoute("/guides/top-kite-spots-aruba")).toBe(true);
    expect(isPublicRoute("/blog")).toBe(true);
    expect(isPublicRoute("/deals")).toBe(true);
    expect(isPublicRoute("/wind")).toBe(true);
    expect(isPublicRoute("/flights")).toBe(true);
    expect(isPublicRoute("/privacy")).toBe(true);
    expect(isPublicRoute("/sitemap.xml")).toBe(true);
  });
});

describe("shouldLoginRedirect", () => {
  it("gates known member pages", () => {
    expect(shouldLoginRedirect("/profile")).toBe(true);
    expect(shouldLoginRedirect("/favorites")).toBe(true);
    expect(shouldLoginRedirect("/alerts")).toBe(true);
    expect(shouldLoginRedirect("/messages/abc")).toBe(true);
  });

  it("does not loginwall unknown or marketing URLs", () => {
    expect(shouldLoginRedirect("/about")).toBe(false);
    expect(shouldLoginRedirect("/contact")).toBe(false);
    expect(shouldLoginRedirect("/pricing")).toBe(false);
    expect(shouldLoginRedirect("/signup")).toBe(false);
    expect(shouldLoginRedirect("/definitely-not-a-page-xyz")).toBe(false);
    expect(shouldLoginRedirect("/guides")).toBe(false);
    expect(shouldLoginRedirect("/guides/top-kite-spots-aruba")).toBe(false);
    expect(shouldLoginRedirect("/deals")).toBe(false);
    expect(shouldLoginRedirect("/wind")).toBe(false);
    expect(shouldLoginRedirect("/flights")).toBe(false);
  });

  it("keeps auth entry and public APIs reachable", () => {
    expect(shouldLoginRedirect("/login")).toBe(false);
    expect(shouldLoginRedirect("/auth/callback")).toBe(false);
    expect(shouldLoginRedirect("/api/wind")).toBe(false);
    expect(shouldLoginRedirect("/api/wind-ask")).toBe(false);
    expect(shouldLoginRedirect("/api/trending")).toBe(false);
    expect(shouldLoginRedirect("/api/search")).toBe(false);
    expect(shouldLoginRedirect("/api/fx")).toBe(false);
    expect(shouldLoginRedirect("/api/auth/me")).toBe(false);
  });

  it("keeps non-public APIs default-deny", () => {
    expect(shouldLoginRedirect("/api/profile/load")).toBe(true);
    expect(shouldLoginRedirect("/api/messages/conversations")).toBe(true);
    expect(shouldLoginRedirect("/api/destinations")).toBe(true);
  });
});

describe("skipAuthLookup", () => {
  it("skips supabase for public pages and unknown document URLs", () => {
    expect(skipAuthLookup("/spots")).toBe(true);
    expect(skipAuthLookup("/about")).toBe(true);
    expect(skipAuthLookup("/guides")).toBe(true);
    expect(skipAuthLookup("/flights")).toBe(true);
    expect(skipAuthLookup("/api/fx")).toBe(true);
  });

  it("still looks up the user on login, welcome, and gated pages", () => {
    expect(skipAuthLookup("/login")).toBe(false);
    expect(skipAuthLookup("/welcome")).toBe(false);
    expect(skipAuthLookup("/profile")).toBe(false);
    expect(skipAuthLookup("/api/profile/load")).toBe(false);
  });
});
