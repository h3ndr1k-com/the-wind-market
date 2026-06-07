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

  // Auto-register invited users into beta_signups so the beta gate never
  // blocks someone the admin explicitly invited from the Supabase dashboard.
  // For users who signed up via the form (already in the table), this is a
  // no-op thanks to the conflict handler.
  const admin = createServiceClient();
  const emailLower = data.user.email.toLowerCase();
  const activatedAt = new Date().toISOString();
  admin
    .from("beta_signups")
    .insert({ email: emailLower, activated_at: activatedAt })
    .then(({ error: insertErr }) => {
      if (insertErr) {
        // Already in the table — just stamp the activation time.
        admin
          .from("beta_signups")
          .update({ activated_at: activatedAt })
          .ilike("email", data.user.email!)
          .then(() => {});
      }
    });

  return response;
}
