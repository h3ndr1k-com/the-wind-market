import { isSupabaseConfigured } from "@/lib/supabase/configured";
import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { createServerClient } from "@supabase/ssr";
import {
  isAuthEntryRoute,
  isServiceRoute,
  shouldLoginRedirect,
  skipAuthLookup,
} from "@/lib/route-access";
import { spotAliasRedirectPath } from "@/lib/spot-aliases";

// Next.js 16.3 renamed the `middleware` file convention to `proxy`.

// Short-lived memo of positively-validated auth cookies. getUser() costs a
// network round-trip to Supabase (cross-region: project is us-west-2, edge
// mostly isn't) on EVERY gated page view — the single biggest TTFB line item
// for signed-in users. A cookie string validated in the last 60s is trusted
// without re-validating; any cookie change (refresh, sign-out) changes the
// key and forces a real check. Tokens live 1h, so 60s of trust is safe, and
// the skipped session-refresh happens on the next cache miss or API call.
const VALIDATED_TTL_MS = 60_000;
const VALIDATED_MAX_ENTRIES = 1000;
const validatedCookies = new Map<string, number>();

function authCookieSig(request: NextRequest): string {
  return request.cookies
    .getAll()
    .filter((c) => c.name.includes("-auth-token"))
    .map((c) => `${c.name}=${c.value}`)
    .join(";");
}

function recentlyValidated(sig: string): boolean {
  const at = validatedCookies.get(sig);
  return at !== undefined && Date.now() - at < VALIDATED_TTL_MS;
}

function markValidated(sig: string) {
  if (validatedCookies.size >= VALIDATED_MAX_ENTRIES) {
    const oldest = validatedCookies.keys().next().value;
    if (oldest !== undefined) validatedCookies.delete(oldest);
  }
  validatedCookies.set(sig, Date.now());
}

export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  // Retired or merged spot slug → permanent redirect to the kept slug.
  const spotTarget = spotAliasRedirectPath(pathname);
  if (spotTarget) {
    const url = request.nextUrl.clone();
    url.pathname = spotTarget;
    return NextResponse.redirect(url, 308);
  }

  // Supabase invite/magic-link emails land on the project's Site URL with
  // ?code=<auth_code> appended (Supabase verifies the token server-side and
  // 302s here with the exchange code). If that arrives anywhere other than
  // /auth/callback, forward it — otherwise the unauthed branch below bounces
  // the user to /login and they describe it as "sent to a sign-in page".
  // Excludes /api/* so route handlers that legitimately accept a ?code= query
  // param aren't hijacked. As of 2026-06-15, only /auth/callback consumes it.
  const authCode = request.nextUrl.searchParams.get("code");
  if (
    authCode &&
    pathname !== "/auth/callback" &&
    !pathname.startsWith("/api/")
  ) {
    const url = request.nextUrl.clone();
    url.pathname = "/auth/callback";
    return NextResponse.redirect(url);
  }

  // Fast path: public content and unknown document URLs skip getUser().
  // Unknown paths must reach Next.js not-found (not /login?from=…). Login
  // and welcome still fall through so authed visitors can be bounced off them.
  if (skipAuthLookup(pathname)) {
    return NextResponse.next({ request });
  }

  if (!isSupabaseConfigured()) {
    if (pathname.startsWith("/api/")) {
      return NextResponse.json({ error: "auth_unconfigured" }, { status: 503 });
    }
    return new NextResponse('<!doctype html><html lang="en"><head><title>Account features unavailable</title></head><body><main><h1>Account features are temporarily unavailable</h1><p>Please try again later. You can still explore spots and plan a trip.</p><a href="/">Explore destinations</a></main></body></html>', {
      status: 503, headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" },
    });
  }

  // Recently-validated session → skip the Supabase round-trip entirely.
  const cookieSig = authCookieSig(request);
  if (cookieSig && recentlyValidated(cookieSig)) {
    if (pathname === "/login" || pathname === "/welcome") {
      const url = request.nextUrl.clone();
      url.pathname = "/";
      url.search = "";
      return NextResponse.redirect(url);
    }
    return NextResponse.next({ request });
  }

  // Build a mutable response so the session-refresh setAll handler can
  // rewrite cookies. Must be reassigned inside setAll per @supabase/ssr docs.
  let response = NextResponse.next({ request });

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet) {
          // Forward new cookies onto the request for downstream handlers,
          // then rebuild the response so the browser receives them too.
          cookiesToSet.forEach(({ name, value }) =>
            request.cookies.set(name, value)
          );
          response = NextResponse.next({ request });
          cookiesToSet.forEach(({ name, value, options }) =>
            response.cookies.set(name, value, options)
          );
        },
      },
    }
  );

  // Local/dev bypass only — never honor BYPASS_AUTH in production deployments.
  if (process.env.NODE_ENV !== "production" && process.env.BYPASS_AUTH === "true") {
    return response;
  }
  if (process.env.NODE_ENV === "production" && process.env.BYPASS_AUTH === "true") {
    console.error("[proxy] BYPASS_AUTH is set in production and was ignored");
  }

  // getUser() validates the JWT with Supabase — safe to use for auth decisions.
  // Don't use getSession() here: it reads from the cookie without re-validation.
  // Bound the round-trip: a hung Supabase Auth call previously left Favorites /
  // Messages soft-nav stuck for ~a minute with no chrome. Fail open to the
  // unauthenticated branch (login redirect for gated pages) after 4s.
  const GET_USER_TIMEOUT_MS = 4_000;
  const user = await Promise.race([
    supabase.auth.getUser().then((r) => r.data.user).catch(() => null),
    new Promise<null>((resolve) =>
      setTimeout(() => resolve(null), GET_USER_TIMEOUT_MS),
    ),
  ]);

  // Allow authenticated users everywhere — except the auth entry pages.
  // Letting them sit on /login or /welcome creates a confusing loop where
  // they "sign in," land back on /login because the icon points there
  // during the auth-loading window, then sign in again.
  if (user) {
    // Remember the (possibly refreshed) cookie set so the next minute of
    // navigation skips validation. Read from the request — setAll forwards
    // refreshed cookies onto it.
    markValidated(authCookieSig(request));
    if (pathname === "/login" || pathname === "/welcome") {
      const url = request.nextUrl.clone();
      url.pathname = "/";
      url.search = "";
      const redirect = NextResponse.redirect(url);
      response.cookies.getAll().forEach(cookie => redirect.cookies.set(cookie));
      return redirect;
    }
    return response;
  }

  // Auth-entry routes are ALWAYS reachable for logged-out users — this MUST
  // come before the invite-only / requiresAuth check, or /login redirects to
  // itself forever and signin is impossible. (Authed users were already
  // handled above and bounced off /login + /welcome.)
  if (isAuthEntryRoute(pathname) || isServiceRoute(pathname)) {
    return response;
  }

  if (shouldLoginRedirect(pathname)) {
    if (pathname.startsWith("/api/")) {
      const denied = NextResponse.json({ error: "not_authenticated" }, { status: 401 });
      response.cookies.getAll().forEach(cookie => denied.cookies.set(cookie));
      return denied;
    }
    const url = request.nextUrl.clone();
    url.pathname = "/login";
    url.search = `?from=${encodeURIComponent(pathname + request.nextUrl.search)}`;
    return NextResponse.redirect(url);
  }

  return response;
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|jpg|jpeg|png|webp|gif|ico|avif)$).*)",
  ],
};
