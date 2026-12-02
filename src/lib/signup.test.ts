import { describe, expect, it } from "vitest";
import { evaluateSignupResponse } from "./signup";

describe("evaluateSignupResponse", () => {
  it("requires confirmation and never treats a session as success", () => {
    const created = evaluateSignupResponse({
      error: null,
      user: { email_confirmed_at: null },
      session: { access_token: "should-not-leak" },
    });
    expect(created).toEqual({
      status: 200,
      body: { ok: true, needs_email_confirmation: true },
    });
  });

  it("fails closed when the dashboard auto-confirms the email", () => {
    const auto = evaluateSignupResponse({
      error: null,
      user: { email_confirmed_at: "2026-01-01T00:00:00Z" },
      session: { access_token: "tok" },
    });
    expect(auto.status).toBe(503);
    if (auto.status === 503) {
      expect(auto.body.error).toMatch(/signup_requires_email_confirm/);
    }
  });

  it("maps duplicate users to the same success shape (no existence oracle)", () => {
    const dup = evaluateSignupResponse({
      error: { message: "User already registered", status: 422 },
      user: null,
      session: null,
    });
    expect(dup).toEqual({
      status: 200,
      body: { ok: true, needs_email_confirmation: true },
    });
  });
});
