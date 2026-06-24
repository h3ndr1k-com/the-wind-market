import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { createServerClient } from "@supabase/ssr";

// Routes that never need authentication. The apex `/` is public: a gated
// homepage redirects crawlers (Googlebot, GPTBot, ClaudeBot, PerplexityBot)
// and first-time visitors to /login, which is fatal for SEO / AI-search
// visibility and hides the home Organization/WebSite JSON-LD. Returning users
// still land on the home and sync their cross-device profile client-side; we
// just no longer force anonymous traffic through /login first. Detail pages
// were already public for SEO and direct-share links.
const PUBLIC_ROUTES = [
  "/",
  "/llms.txt",
  "/manifest.webmanifest",
  "/spots",
  "/locations",
  "/community",
  "/deals",
  "/destinations",
  "/guides",
  "/wind",   // focused wind page (forecast + by-month) — public content like /spots
  "/api/wind",
  "/api/flights",
  "/api/alerts",
  "/api/cron",
  "/api/auth",
  "/auth",
  "/login",
  "/welcome",
  // NOTE: /profile is deliberately NOT public. Middleware is the single auth
  // gate for it — unauthed users get redirected to /login?from=/profile here,
  // using the auth cookie the browser always sends (works in Brave/Arc/
  // incognito where client-side getSession can't read it). This replaces the
  // old client-side sign-in card, which raced and bounced authed users.
  "/gate",    // legacy — now redirects to /login, but exempt to avoid loops
  "/privacy",
  "/terms",
  "/safety",
  "/support",
  "/sitemap.xml",
  "/robots.txt",
];

function isPublicRoute(pathname: string): boolean {
  return PUBLIC_ROUTES.some(
    (route) => pathname === route || pathname.startsWith(route + "/")
  );
}

// Routes a logged-out user MUST always reach to authenticate. Without this
// carve-out, redirecting unauthed users to /login would also redirect /login
// itself (an infinite, ever-nesting ?from= redirect loop) and 307 the
// /api/auth/* endpoints, making it impossible to sign in at all.
const AUTH_ENTRY_ROUTES = ["/login", "/welcome", "/auth", "/api/auth", "/gate"];

function isAuthEntryRoute(pathname: string): boolean {
  return AUTH_ENTRY_ROUTES.some(
    (route) => pathname === route || pathname.startsWith(route + "/")
  );
}

// Machine-to-machine endpoints that authenticate themselves via CRON_SECRET.
// Vercel Cron requests carry no session cookie, so the invite-only lockdown
// below would 307 them to /login and the jobs would silently never run.
const SERVICE_ROUTES = ["/api/cron", "/api/alerts/check"];

function isServiceRoute(pathname: string): boolean {
  return SERVICE_ROUTES.some(
    (route) => pathname === route || pathname.startsWith(route + "/")
  );
}

export async function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;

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

  // Local dev bypass — set BYPASS_AUTH=true in .env.local to skip auth checks.
  if (process.env.BYPASS_AUTH === "true") return response;

  // getUser() validates the JWT with Supabase — safe to use for auth decisions.
  // Don't use getSession() here: it reads from the cookie without re-validation.
  const {
    data: { user },
  } = await supabase.auth.getUser();

  // Allow authenticated users everywhere — except the auth entry pages.
  // Letting them sit on /login or /welcome creates a confusing loop where
  // they "sign in," land back on /login because the icon points there
  // during the auth-loading window, then sign in again.
  if (user) {
    if (pathname === "/login" || pathname === "/welcome") {
      const url = request.nextUrl.clone();
      url.pathname = "/";
      url.search = "";
      return NextResponse.redirect(url);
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

  // Unauthenticated: only non-public routes require sign-in. Public content
  // (spots, locations, deals, wind) stays open; /profile and other gated
  // routes redirect to /login.
  const requiresAuth = !isPublicRoute(pathname);
  if (requiresAuth) {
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
