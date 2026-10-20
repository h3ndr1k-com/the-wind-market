import { z } from "zod";
import { isSupabaseConfigured, authUnconfiguredResponse } from "@/lib/supabase/configured";
import { NextRequest, NextResponse } from "next/server";
import { createServerClient } from "@supabase/ssr";
import { checkAuthRateLimit } from "@/lib/auth-rate-limiter";
import { trustedClientIdentity } from "@/lib/client-identity";
import { getSiteUrl } from "@/lib/site-url";
import { evaluateSignupResponse, SIGNUP_MIN_PASSWORD } from "@/lib/signup";

// POST { email, password } → { ok: true, needs_email_confirmation: true }
//
// Public signup must prove email ownership. We use the anon signUp() path
// (never admin.createUser({ email_confirm: true })) and never return session
// tokens. Invitees do not use this route — they arrive via /auth/confirm
// (type=invite) and set a password on /auth/setup.

export async function POST(request: NextRequest) {
  const parsed = z.object({ email: z.string().trim().email().max(320), password: z.string().min(1).max(1024) }).safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "invalid_params" }, { status: 400 });
  const { email, password } = parsed.data;
  if (!email || !password) {
    return NextResponse.json({ error: "missing_params" }, { status: 400 });
  }
  if (password.length < SIGNUP_MIN_PASSWORD) {
    return NextResponse.json(
      { error: "Password must be at least 8 characters." },
      { status: 400 },
    );
  }

  const identity = trustedClientIdentity(request);
  const rate = await checkAuthRateLimit(identity.key, email);
  if (!rate.allowed) {
    return NextResponse.json(
      { error: rate.unavailable ? "auth_unavailable" : "rate_limited" },
      { status: rate.unavailable ? 503 : 429, headers: { "Retry-After": String(rate.retryAfter ?? 900) } },
    );
  }

  if (!isSupabaseConfigured()) return authUnconfiguredResponse();

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !anon) {
    return NextResponse.json({ error: "auth_unconfigured" }, { status: 503 });
  }

  // Cookie writes are discarded: even if the dashboard has Confirm email off
  // and signUp() returns a session, we must not persist it.
  const supabase = createServerClient(url, anon, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll() {},
    },
  });

  const emailNorm = email.trim().toLowerCase();
  const { data, error: signUpError } = await supabase.auth.signUp({
    email: emailNorm,
    password,
    options: {
      emailRedirectTo: `${getSiteUrl()}/auth/callback`,
    },
  });

  const outcome = evaluateSignupResponse({
    error: signUpError
      ? { message: signUpError.message, status: (signUpError as { status?: number }).status }
      : null,
    user: data.user,
    session: data.session,
  });

  return NextResponse.json(outcome.body, { status: outcome.status });
}
