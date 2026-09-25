import { afterEach, describe, expect, it, vi } from "vitest";
import {
  expireAuthCookies,
  isSupabaseAuthCookie,
  readAccessTokenFromCookies,
  revokeRefreshTokenInBackground,
} from "./signout-cookies";

describe("signout cookies", () => {
  it("identifies supabase auth cookies including chunks", () => {
    expect(isSupabaseAuthCookie("sb-abc-auth-token")).toBe(true);
    expect(isSupabaseAuthCookie("sb-abc-auth-token.0")).toBe(true);
    expect(isSupabaseAuthCookie("sb-abc-auth-token.1")).toBe(true);
    expect(isSupabaseAuthCookie("theme")).toBe(false);
  });

  it("expires every auth cookie and leaves others alone", () => {
    const set = vi.fn();
    expireAuthCookies(
      [{ name: "sb-ref-auth-token" }, { name: "sb-ref-auth-token.0" }, { name: "other" }],
      set,
    );
    expect(set).toHaveBeenCalledTimes(2);
    expect(set).toHaveBeenCalledWith("sb-ref-auth-token", "", { maxAge: 0, path: "/" });
    expect(set).toHaveBeenCalledWith("sb-ref-auth-token.0", "", { maxAge: 0, path: "/" });
  });

  it("reads access_token from a single JSON cookie", () => {
    const token = readAccessTokenFromCookies([
      {
        name: "sb-ref-auth-token",
        value: JSON.stringify({ access_token: "jwt-abc", refresh_token: "r" }),
      },
    ]);
    expect(token).toBe("jwt-abc");
  });

  it("reads access_token from chunked cookies", () => {
    const json = JSON.stringify({ access_token: "chunked-jwt", refresh_token: "r" });
    const mid = Math.ceil(json.length / 2);
    const token = readAccessTokenFromCookies([
      { name: "sb-ref-auth-token.0", value: json.slice(0, mid) },
      { name: "sb-ref-auth-token.1", value: json.slice(mid) },
    ]);
    expect(token).toBe("chunked-jwt");
  });
});

describe("revokeRefreshTokenInBackground", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it("POSTs GoTrue logout without awaiting callers", () => {
    process.env.NEXT_PUBLIC_SUPABASE_URL = "https://proj.supabase.co/";
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "anon";
    const fetchMock = vi.fn().mockResolvedValue(new Response(null, { status: 204 }));
    vi.stubGlobal("fetch", fetchMock);

    revokeRefreshTokenInBackground("jwt-xyz");

    expect(fetchMock).toHaveBeenCalledWith(
      "https://proj.supabase.co/auth/v1/logout?scope=global",
      expect.objectContaining({
        method: "POST",
        headers: expect.objectContaining({
          Authorization: "Bearer jwt-xyz",
          apikey: "anon",
        }),
      }),
    );
  });
});
