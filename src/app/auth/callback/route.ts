import { isSupabaseConfigured, authUnconfiguredResponse } from "@/lib/supabase/configured";
import { NextRequest, NextResponse } from "next/server";
import { createServerClient, type CookieOptions } from "@supabase/ssr";
import { canonicalizeSiteUrl } from "@/lib/site-url";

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
  if (!isSupabaseConfigured()) return authUnconfiguredResponse();
  const { searchParams, origin: requestOrigin } = new URL(request.url);
  const origin = process.env.NEXT_PUBLIC_SITE_URL
    ? canonicalizeSiteUrl(process.env.NEXT_PUBLIC_SITE_URL)
    : requestOrigin;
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

  return response;
}
