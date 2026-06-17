import { NextRequest, NextResponse } from "next/server";
import { createServerClient, type CookieOptions } from "@supabase/ssr";
import { createServiceClient } from "@/lib/supabase/server";
import { checkAuthRateLimit } from "@/lib/auth-rate-limiter";

// POST { email, password } → { ok: true, access_token, refresh_token } + Set-Cookie.
//
// Creates a Supabase auth user with email_confirm:true (so they don't need to
// click a verification email) and immediately signs them in. Returns the
// session tokens so the browser client can call setSession() — same dual-write
// pattern as verify-otp.
//
// Password rules are enforced by Supabase's auth.config (default min length 6).
// We only do a sanity check here for early-out errors.
export async function POST(request: NextRequest) {
  const { email, password } = (await request.json()) as {
    email?: string;
    password?: string;
  };
  if (!email || !password) {
    return NextResponse.json({ error: "missing_params" }, { status: 400 });
  }
  if (password.length < 8) {
    return NextResponse.json(
      { error: "Password must be at least 8 characters." },
      { status: 400 },
    );
  }

  const ip =
    request.headers.get("x-forwarded-for")?.split(",")[0].trim() ??
    request.headers.get("x-real-ip") ??
    "unknown";
  const rate = checkAuthRateLimit(ip, email);
  if (!rate.allowed) {
    return NextResponse.json(
      { error: "rate_limited" },
      { status: 429, headers: { "Retry-After": String(rate.retryAfter ?? 900) } },
    );
  }

  // 1) Beta gate. If BETA_INVITE_ONLY=true and the email isn't on beta_signups,
  //    reject before we create anything. Dashboard-invited users are normally
  //    enrolled into beta_signups by the on_auth_user_invited DB trigger
  //    (migration 010). Fallback: if beta_signups misses someone (trigger
  //    silently failed, user invited before migration 010 was applied, etc.),
  //    page through auth.users and allow through if they have invited_at set.
  //    That way a legitimately-invited user is never stuck behind the gate.
  if (process.env.BETA_INVITE_ONLY === "true") {
    const admin = createServiceClient();
    const lower = email.trim().toLowerCase();

    const { data: betaRow } = await admin
      .from("beta_signups")
      .select("id")
      .ilike("email", lower)
      .limit(1)
      .maybeSingle();

    let allowed = !!betaRow;

    if (!allowed) {
      // Fallback — admin.auth.admin.listUsers has no email filter, so page
      // through. perPage=1000 keeps this O(1) for any reasonable beta size.
      const { data: page, error: listErr } = await admin.auth.admin.listUsers({
        page: 1,
        perPage: 1000,
      });
      if (!listErr) {
        allowed = page.users.some(
          (u) => u.email?.toLowerCase() === lower && !!u.invited_at,
        );
      }
    }

    if (!allowed) {
      return NextResponse.json(
        { error: "You're not on the beta list yet. Request access at thewindmarket.com." },
        { status: 403 },
      );
    }
  }

  // 2) Create the auth user with email pre-confirmed. admin.createUser bypasses
  //    the "Confirm email" toggle entirely — they're signed in on the first try.
  const admin = createServiceClient();
  const { error: createError } = await admin.auth.admin.createUser({
    email: email.trim().toLowerCase(),
    password,
    email_confirm: true,
  });
  if (createError) {
    // 422 = user already exists. Surface a friendly message so the UI can
    // suggest "sign in instead" without exposing internal codes.
    const exists =
      createError.message.toLowerCase().includes("already") ||
      createError.message.toLowerCase().includes("duplicate") ||
      (createError as { status?: number }).status === 422;
    return NextResponse.json(
      {
        error: exists
          ? "An account with this email already exists. Sign in instead — or if you got an invite email, use the link in it to set your password."
          : createError.message,
      },
      { status: exists ? 409 : 400 },
    );
  }

  // 3) Sign in to get a session. Same pendingCookies pattern as verify-otp so
  //    middleware sees the auth cookies on the very next request.
  const pendingCookies: Array<{ name: string; value: string; options: CookieOptions }> = [];
  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach((c) => pendingCookies.push(c));
        },
      },
    },
  );

  const { data, error: signInError } = await supabase.auth.signInWithPassword({
    email: email.trim().toLowerCase(),
    password,
  });
  if (signInError || !data.session) {
    return NextResponse.json(
      { error: signInError?.message ?? "no_session_after_signup" },
      { status: 500 },
    );
  }

  const { access_token, refresh_token } = data.session;
  const response = NextResponse.json({ ok: true, access_token, refresh_token });
  pendingCookies.forEach(({ name, value, options }) =>
    response.cookies.set(name, value, options),
  );
  return response;
}
