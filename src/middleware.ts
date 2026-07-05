import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { createServerClient } from "@supabase/ssr";

// Routes that never need authentication. The apex `/` was removed: typing
// thewindmarket.com in a fresh browser now redirects to /login so returning
// users can sync their cross-device profile. Spot/location/deal detail pages
// stay public for SEO and direct-share links.
const PUBLIC_ROUTES = [
  "/spots",
  "/locations",
  "/community",
  "/riders",  // public rider profiles — shareable like /spots; API under /api/community
  "/deals",
  "/destinations",
  "/blog",   // SEO content — must be crawlable/public (was missing; /guides merged in)
  "/wind",   // focused wind page (forecast + by-month) — public content like /spots
  "/api/wind",
  "/api/flights",
  // Community reads must work for anon visitors — /community is public and its
  // client fetches these. Writes stay safe: every POST/PATCH handler checks
  // getUser() itself (401) and RLS enforces ownership underneath.
  "/api/community",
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

  // Fast path: public content pages (spots, deals, community, wind, blog…)
  // need no auth decision at all, so skip the Supabase getUser() round-trip —
  // it added its full network latency to TTFB on EVERY page view, including
  // CDN-static pages. Only /login and /welcome among public routes need the
  // user (authed visitors get bounced off them below), so they fall through.
  // Session-cookie refresh still happens on every gated page and API call,
  // which any signed-in session hits constantly — nothing expires from this.
  if (
    isPublicRoute(pathname) &&
    pathname !== "/login" &&
    pathname !== "/welcome"
  ) {
    return NextResponse.next({ request });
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
    // Remember the (possibly refreshed) cookie set so the next minute of
    // navigation skips validation. Read from the request — setAll forwards
    // refreshed cookies onto it.
    markValidated(authCookieSig(request));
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
