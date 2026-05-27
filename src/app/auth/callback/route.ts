import { NextRequest, NextResponse } from "next/server";
import { createServerClient } from "@supabase/ssr";
import { createServiceClient } from "@/lib/supabase/server";

// Magic-link callback. User clicks the link in their email and lands here
// with ?code=... — we exchange it for a session and redirect to the home
// page (/), the default post-auth destination.
//
// Critical: cookies must be set directly on the *redirect response* object
// (via setAll closure), NOT via next/headers cookies(). Next.js does not
// reliably forward cookie mutations from next/headers onto a
// NextResponse.redirect() — only NextResponse.next() gets them. The OTP
// route (/api/auth/verify-otp) already does this correctly; we mirror that
// pattern here so users who click the email link instead of typing the code
// also end up with a persistent session that survives middleware.
export async function GET(request: NextRequest) {
  const { searchParams, origin } = new URL(request.url);
  const code = searchParams.get("code");

  if (!code) {
    return NextResponse.redirect(`${origin}/login?error=invalid-link`);
  }

  const response = NextResponse.redirect(`${origin}/`);

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value, options }) =>
            response.cookies.set(name, value, options),
          );
        },
      },
    },
  );

  const { data, error } = await supabase.auth.exchangeCodeForSession(code);

  if (error || !data.user?.email) {
    return NextResponse.redirect(`${origin}/login?error=invalid-link`);
  }

  // Fire-and-forget activation stamp.
  const admin = createServiceClient();
  admin
    .from("beta_signups")
    .update({ activated_at: new Date().toISOString() })
    .ilike("email", data.user.email)
    .is("activated_at", null)
    .then(() => {});

  return response;
}
