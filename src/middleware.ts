import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";

// Private-beta password gate. Cookie value is sha256(password + ":" + secret),
// non-forgeable without both env vars. Gate is disabled when either env var
// is unset, which keeps local dev frictionless.
const GATE_COOKIE = "wind_gate";

async function expectedGateCookie(password: string, secret: string): Promise<string> {
  const encoder = new TextEncoder();
  const data = encoder.encode(`${password}:${secret}`);
  const hash = await crypto.subtle.digest("SHA-256", data);
  return Array.from(new Uint8Array(hash))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

// Default-deny: only these routes are publicly accessible.
// Everything else will require auth once Phase 2 is live.
const PUBLIC_ROUTES = [
  "/",
  "/spots",
  "/locations",
  "/community",
  "/deals",
  "/api/wind",
  "/api/flights",
  "/auth",
];

function isPublicRoute(pathname: string): boolean {
  return PUBLIC_ROUTES.some(
    (route) => pathname === route || pathname.startsWith(route + "/")
  );
}

export async function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;

  // ─── Beta gate ────────────────────────────────────────────────────
  const password = process.env.GATE_PASSWORD ?? "";
  const secret = process.env.GATE_SECRET ?? "";
  if (password && secret) {
    // /gate and its API must always pass — otherwise we redirect-loop.
    // Cron endpoints are also exempt: they do their own bearer/x-vercel-cron
    // auth, and Vercel's scheduler can't carry a beta-gate cookie.
    const gateExempt =
      pathname === "/gate" ||
      pathname.startsWith("/api/gate") ||
      pathname.startsWith("/api/cron") ||
      pathname.startsWith("/api/alerts/check");
    if (!gateExempt) {
      const cookie = request.cookies.get(GATE_COOKIE)?.value;
      const expected = await expectedGateCookie(password, secret);
      if (cookie !== expected) {
        const url = request.nextUrl.clone();
        url.pathname = "/gate";
        url.search = `?from=${encodeURIComponent(pathname + request.nextUrl.search)}`;
        return NextResponse.redirect(url);
      }
    }
  }

  if (isPublicRoute(pathname)) {
    return NextResponse.next();
  }

  // Phase 2: Check auth session here.
  // For now, allow all traffic (no auth system yet).
  return NextResponse.next();
}

export const config = {
  // Skip middleware on Next internals and any static asset extension.
  // Without the raster image extensions here, /public/images/* redirects
  // through the beta gate and 307s instead of serving the file.
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|jpg|jpeg|png|webp|gif|ico|avif)$).*)",
  ],
};
