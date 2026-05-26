import { NextRequest, NextResponse } from "next/server";
import { createServerClient } from "@supabase/ssr";
import type { CookieOptions } from "@supabase/ssr";

// POST { email, token } → { ok: true, access_token, refresh_token } + Set-Cookie.
//
// Two things must both happen before the client navigates:
//  1. Auth cookies on the HTTP response — so middleware's getUser() works on the
//     very next server request.
//  2. access_token + refresh_token in the JSON body — so LoginClient can call
//     supabase.auth.setSession() and write to the browser client's storage
//     (localStorage / document.cookie). Without this, createBrowserClient
//     never learns about the session and getSession() returns null on every
//     fresh page mount after client-side navigation.
export async function POST(request: NextRequest) {
  const { email, token } = (await request.json()) as { email?: string; token?: string };
  if (!email || !token) {
    return NextResponse.json({ error: "missing_params" }, { status: 400 });
  }

  // Collect cookies written by Supabase before we build the response so they
  // can be applied to the final response object (which we create after we have
  // the session tokens).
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

  const { access_token, refresh_token } = data.session;
  const response = NextResponse.json({ ok: true, access_token, refresh_token });
  pendingCookies.forEach(({ name, value, options }) =>
    response.cookies.set(name, value, options)
  );
  return response;
}
