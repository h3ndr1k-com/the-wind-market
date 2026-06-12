import { NextRequest, NextResponse } from "next/server";
import { createServerClient, type CookieOptions } from "@supabase/ssr";
import { createServiceClient } from "@/lib/supabase/server";

// Magic-link / invite callback. User clicks the link in their email and lands
// here with ?code=... — we exchange it for a session and redirect.
//
// Invited users (dashboard "Invite user") have `user.invited_at` set. We send
// them to /auth/setup so they can set a password and preferences before hitting
// the app. Everyone else (magic-link login, password-reset) goes to /.
//
// Cookie note: cookies are collected into `pendingCookies` and applied to the
// final redirect response. We can't create the response before the exchange
// because the destination depends on the user type.
export async function GET(request: NextRequest) {
  const { searchParams, origin } = new URL(request.url);
  const code = searchParams.get("code");

  if (!code) {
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

  const { data, error } = await supabase.auth.exchangeCodeForSession(code);

  if (error || !data.user?.email) {
    return NextResponse.redirect(`${origin}/login?error=invalid-link`);
  }

  // Invited users land on /auth/setup to set a password + preferences.
  // Returning users (magic-link re-auth, etc.) go straight to /.
  const isInvite = !!data.user.invited_at;
  const dest = isInvite
    ? `/auth/setup?email=${encodeURIComponent(data.user.email)}`
    : "/";

  const response = NextResponse.redirect(`${origin}${dest}`);
  pendingCookies.forEach(({ name, value, options }) =>
    response.cookies.set(name, value, options),
  );

  // Auto-register into beta_signups and stamp first activation. Must be
  // awaited: on Vercel the function freezes after the response is returned,
  // so a fire-and-forget insert silently never runs. Duplicate (already on
  // the list, e.g. enrolled by the on_auth_user_invited trigger) falls
  // through to the update.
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
