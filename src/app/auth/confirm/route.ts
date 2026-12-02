import { isSupabaseConfigured, authUnconfiguredResponse } from "@/lib/supabase/configured";
import { NextRequest, NextResponse } from "next/server";
import { createServerClient, type CookieOptions } from "@supabase/ssr";
import { createServiceClient } from "@/lib/supabase/server";
import { safeInternalPath } from "@/lib/safe-redirect";

// Token-hash callback (Supabase Server-Side Auth pattern). The invite email
// template links here with ?token_hash=…&type=invite&next=/auth/setup. We
// verify the token-hash on the server (no PKCE code_verifier required, which
// is what makes this the most reliable shape for invite emails), set cookies,
// and redirect to `next`.
//
// Why a second route alongside /auth/callback: /auth/callback expects
// ?code= (PKCE code exchange, used by the magic-link flow that originates
// in-browser). Invites originate from the Supabase Dashboard so there's no
// code_verifier on the user's device — token_hash + verifyOtp is the
// canonical pattern.
export async function GET(request: NextRequest) {
  if (!isSupabaseConfigured()) return authUnconfiguredResponse();
  const { searchParams, origin } = new URL(request.url);
  const tokenHash = searchParams.get("token_hash");
  const type = searchParams.get("type") as
    | "invite"
    | "recovery"
    | "email"
    | "email_change"
    | null;
  const rawNext = searchParams.get("next") ?? "/";
  // Defense-in-depth: only allow internal redirects so a poisoned email
  // template can't bounce users to a phishing page (blocks // and /\ too).
  const next = safeInternalPath(rawNext) ?? "/";

  if (!tokenHash || !type) {
    return NextResponse.redirect(`${origin}/login?error=invalid-link`);
  }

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

  const { data, error } = await supabase.auth.verifyOtp({
    token_hash: tokenHash,
    type,
  });

  if (error || !data.user?.email) {
    return NextResponse.redirect(`${origin}/login?error=invalid-link`);
  }

  // Invited users always land on /auth/setup — the dedicated "Welcome to the
  // beta" onboarding page (sport, home city, password). Unlike /welcome it
  // does NOT bounce already-authed users to the homepage, which matters here:
  // clicking the invite link establishes a session via verifyOtp above, so by
  // the time the user reaches the page they ARE authed. /welcome's
  // "authed + completedAt → redirect home" guard fired for invitees whose
  // test profile already had completedAt, dumping them on the homepage instead
  // of the password form. /auth/setup has no such guard. The email param
  // pre-fills the read-only field. Overrides any `next` the template set.
  // Other types (recovery, magic, email_change) honour `next` as before.
  const dest =
    type === "invite"
      ? `/auth/setup?email=${encodeURIComponent(data.user.email)}`
      : next;

  const response = NextResponse.redirect(`${origin}${dest}`);
  pendingCookies.forEach(({ name, value, options }) =>
    response.cookies.set(name, value, options),
  );

  // Mirror /auth/callback's beta_signups activation stamp so the cron + gate
  // know this user has actually shown up. The on_auth_user_invited trigger
  // already created the row at invite time; this just records first arrival.
  const admin = createServiceClient();
  const emailLower = data.user.email.toLowerCase();
  const activatedAt = new Date().toISOString();
  const { error: insertErr } = await admin
    .from("beta_signups")
    .insert({ email: emailLower, activated_at: activatedAt });
  if (insertErr) {
    const { error: updateErr } = await admin
      .from("beta_signups")
      .update({ activated_at: activatedAt })
      .ilike("email", emailLower);
    if (updateErr) {
      console.error("beta_signups activation stamp failed:", updateErr.message);
    }
  }

  return response;
}
