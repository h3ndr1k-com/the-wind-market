import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const signUp = vi.fn();

vi.mock("@supabase/ssr", () => ({
  createServerClient: vi.fn(() => ({
    auth: { signUp },
  })),
}));

vi.mock("@/lib/auth-rate-limiter", () => ({
  checkAuthRateLimit: () => ({ allowed: true }),
}));

import { NextRequest } from "next/server";
import { POST } from "@/app/api/auth/signup/route";

function request(body: unknown, headers: Record<string, string> = {}) {
  return new NextRequest("http://localhost/api/auth/signup", {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify(body),
  });
}

describe("POST /api/auth/signup", () => {
  beforeEach(() => {
    signUp.mockReset();
    process.env.NEXT_PUBLIC_SUPABASE_URL = "http://supabase.test";
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "anon";
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("creates an unconfirmed user and never returns session tokens", async () => {
    signUp.mockResolvedValue({
      data: {
        user: { id: "u1", email: "a@b.co", email_confirmed_at: null },
        session: { access_token: "leak", refresh_token: "leak" },
      },
      error: null,
    });

    const res = await POST(
      request({ email: "a@b.co", password: "password12" }),
    );
    const json = await res.json();

    expect(res.status).toBe(200);
    expect(json.ok).toBe(true);
    expect(json.needs_email_confirmation).toBe(true);
    expect(json.access_token).toBeUndefined();
    expect(json.refresh_token).toBeUndefined();
    expect(signUp).toHaveBeenCalledTimes(1);
    const arg = signUp.mock.calls[0][0] as { email: string; options: { emailRedirectTo: string } };
    expect(arg.email).toBe("a@b.co");
    expect(arg.options.emailRedirectTo).toMatch(/\/auth\/callback$/);
  });

  it("does not confirm email via admin.createUser", async () => {
    signUp.mockResolvedValue({
      data: { user: { email_confirmed_at: null }, session: null },
      error: null,
    });
    await POST(request({ email: "a@b.co", password: "password12" }));
    expect(JSON.stringify(signUp.mock.calls)).not.toMatch(/email_confirm/);
  });
});
