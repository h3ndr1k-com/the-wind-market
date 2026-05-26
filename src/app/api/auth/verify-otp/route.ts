import { NextRequest, NextResponse } from "next/server";
import { createServerClient } from "@supabase/ssr";

// POST { email, token } → { ok: true } with Set-Cookie on the response.
// We build the Supabase client against the *response* object directly so
// the session cookies are guaranteed to appear in the HTTP response headers
// rather than being buffered through next/headers (which can silently no-op
// in some Route Handler contexts).
export async function POST(request: NextRequest) {
  const { email, token } = (await request.json()) as { email?: string; token?: string };
  if (!email || !token) {
    return NextResponse.json({ error: "missing_params" }, { status: 400 });
  }

  // Start with the success response; cookies are set onto it by setAll below.
  const response = NextResponse.json({ ok: true });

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
            response.cookies.set(name, value, options)
          );
        },
      },
    }
  );

  const { data, error } = await supabase.auth.verifyOtp({
    email,
    token,
    type: "email",
  });

  if (error || !data.session) {
    return NextResponse.json(
      { error: error?.message ?? "no_session" },
      { status: 401 },
    );
  }

  return response;
}
