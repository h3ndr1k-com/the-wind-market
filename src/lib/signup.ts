// Public signup policy. Invitees never use this path — they already have an
// auth.users row created by the dashboard invite and set a password via
// /api/auth/set-password on /auth/setup (and the invitee branch of /welcome).

export const SIGNUP_MIN_PASSWORD = 8;

export type SignupSuccess = {
  status: 200;
  body: { ok: true; needs_email_confirmation: true };
};

export type SignupFailure = {
  status: 400 | 409 | 500 | 503;
  body: { error: string };
};

export type SignupOutcome = SignupSuccess | SignupFailure;

function isExistingUserError(message: string, status?: number): boolean {
  const lower = message.toLowerCase();
  return (
    status === 422 ||
    lower.includes("already") ||
    lower.includes("duplicate") ||
    lower.includes("registered")
  );
}

/**
 * Decide the public-signup HTTP result from a Supabase signUp() response.
 * Never returns session tokens. Immediately-confirmed users mean Confirm
 * email is off in the dashboard — fail closed instead of trusting unowned
 * addresses.
 */
export function evaluateSignupResponse(input: {
  error: { message: string; status?: number } | null;
  user: { email_confirmed_at?: string | null } | null;
  session: unknown;
}): SignupOutcome {
  if (input.error) {
    if (isExistingUserError(input.error.message, input.error.status)) {
      return {
        status: 409,
        body: {
          error:
            "An account with this email already exists. Sign in instead — or if you got an invite email, use the link in it to set your password. If you just signed up, check your inbox for the confirmation link.",
        },
      };
    }
    return { status: 400, body: { error: input.error.message } };
  }

  if (!input.user) {
    return { status: 500, body: { error: "signup_failed" } };
  }

  if (input.user.email_confirmed_at) {
    return {
      status: 503,
      body: {
        error:
          "signup_requires_email_confirm: public signup must verify email ownership. Enable Confirm email in Supabase Auth settings.",
      },
    };
  }

  // A session here would mean the dashboard auto-signed them in without
  // confirming. We still refuse tokens; the route must not Set-Cookie.
  return {
    status: 200,
    body: { ok: true, needs_email_confirmation: true },
  };
}
