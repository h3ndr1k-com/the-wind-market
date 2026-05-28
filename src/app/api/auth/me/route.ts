import { NextRequest, NextResponse } from "next/server";
import { createServerClient, type CookieOptions } from "@supabase/ssr";

export const dynamic = "force-dynamic";
export const revalidate = 0;
export const fetchCache = "force-no-store";

// Returns the server-validated current user AND the session tokens that the
// browser client needs to make authenticated DB calls.
//
// Cookie strategy: read directly from request.cookies — same pattern as
// src/middleware.ts. We previously used `cookies()` from next/headers via
// createSessionClient, which works fine on Edge runtime (middleware) but
// has at least one observed failure mode on Node serverless lambdas in
// Next 16/Turbopack: it returns user=null even with valid auth cookies.
// Mirroring the middleware approach gives us the exact same code path
// that we KNOW works for the middleware's getUser() validation.
export async function GET(request: NextRequest) {
  const pendingCookies: Array<{ name: string; value: string; options: CookieOptions }> = [];
  try {
    const cookieNames = request.cookies.getAll().map((c) => c.name);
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

    const { data: { user }, error } = await supabase.auth.getUser();
    const { data: { session } } = await supabase.auth.getSession();
    console.log(
      `[api/auth/me] cookies=[${cookieNames.join(",")}] user=${user?.id ?? "null"} email=${user?.email ?? "-"} hasSession=${!!session} err=${error?.message ?? "-"}`,
    );
    const response = NextResponse.json(
      {
        user,
        access_token: session?.access_token ?? null,
        refresh_token: session?.refresh_token ?? null,
      },
      {
        headers: {
          "Cache-Control": "private, no-store, must-revalidate",
          Vary: "Cookie",
        },
      },
    );
    pendingCookies.forEach(({ name, value, options }) =>
      response.cookies.set(name, value, options),
    );
    return response;
  } catch (err) {
    console.error(
      `[api/auth/me] exception: ${err instanceof Error ? err.message : "unknown"}`,
    );
    return NextResponse.json(
      { user: null, access_token: null, refresh_token: null },
      {
        headers: {
          "Cache-Control": "private, no-store, must-revalidate",
          Vary: "Cookie",
        },
      },
    );
  }
}
