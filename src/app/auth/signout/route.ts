import { NextRequest, NextResponse } from "next/server";
import { createServerClient } from "@supabase/ssr";

// Sign out reliably. Build the redirect response FIRST, then let
// supabase.auth.signOut() write the cookie-removal headers onto it via the
// setAll callback — the same request.cookies/response.cookies pattern that
// middleware and /api/profile/* use. The old version used createSessionClient
// (cookies() from next/headers), which has been unreliable on Node lambdas in
// this app; signOut() there could invalidate the server session without the
// Set-Cookie reaching the browser, leaving a stale auth cookie so the user
// appeared still-logged-in. This guarantees the cookie is expired.
export async function GET(request: NextRequest) {
  const response = NextResponse.redirect(new URL("/", request.url));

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

  // Triggers setAll with the auth cookies set to empty/expired → written onto
  // the redirect response, so the browser drops them.
  await supabase.auth.signOut();

  // Belt-and-suspenders: explicitly expire any Supabase auth cookie (and its
  // chunked variants sb-<ref>-auth-token.0/.1/…) in case signOut didn't emit
  // a removal for every chunk.
  for (const { name } of request.cookies.getAll()) {
    if (name.startsWith("sb-") && name.includes("-auth-token")) {
      response.cookies.set(name, "", { maxAge: 0, path: "/" });
    }
  }

  return response;
}
