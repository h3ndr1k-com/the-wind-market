import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const afterMock = vi.fn((fn: () => void) => {
  fn();
});

vi.mock("next/server", async () => {
  const actual = await vi.importActual<typeof import("next/server")>("next/server");
  return { ...actual, after: (...args: unknown[]) => afterMock(...(args as [() => void])) };
});

vi.mock("@/lib/supabase/signout-cookies", async () => {
  const actual = await vi.importActual<typeof import("@/lib/supabase/signout-cookies")>(
    "@/lib/supabase/signout-cookies",
  );
  return {
    ...actual,
    revokeRefreshTokenInBackground: vi.fn(),
  };
});

import { GET } from "@/app/auth/signout/route";
import { revokeRefreshTokenInBackground } from "@/lib/supabase/signout-cookies";

function signoutRequest(cookieHeader: string) {
  return new NextRequest("http://localhost/auth/signout", {
    headers: { cookie: cookieHeader },
  });
}

describe("GET /auth/signout", () => {
  beforeEach(() => {
    afterMock.mockClear();
    vi.mocked(revokeRefreshTokenInBackground).mockClear();
  });

  it("redirects home immediately and expires auth cookies without calling supabase.auth.signOut", async () => {
    const session = JSON.stringify({ access_token: "jwt-1", refresh_token: "r1" });
    const res = await GET(signoutRequest(`sb-proj-auth-token=${encodeURIComponent(session)}`));

    expect(res.status).toBe(307);
    expect(res.headers.get("location")).toBe("http://localhost/");
    const expired = res.cookies.get("sb-proj-auth-token");
    expect(expired?.value).toBe("");
    expect(expired?.maxAge).toBe(0);
    expect(revokeRefreshTokenInBackground).toHaveBeenCalledWith("jwt-1");
    expect(afterMock).toHaveBeenCalled();
  });

  it("still redirects when there is no session cookie", async () => {
    const res = await GET(signoutRequest("theme=dark"));
    expect(res.status).toBe(307);
    expect(res.headers.get("location")).toBe("http://localhost/");
    expect(revokeRefreshTokenInBackground).not.toHaveBeenCalled();
  });

  it("does not wait for background revoke before redirecting", async () => {
    afterMock.mockImplementation((fn: () => void) => {
      setTimeout(fn, 30_000);
    });
    const session = JSON.stringify({ access_token: "jwt-slow", refresh_token: "r" });
    const started = Date.now();
    const res = await GET(signoutRequest(`sb-proj-auth-token=${encodeURIComponent(session)}`));
    expect(Date.now() - started).toBeLessThan(100);
    expect(res.status).toBe(307);
    expect(revokeRefreshTokenInBackground).not.toHaveBeenCalled();
  });
});
