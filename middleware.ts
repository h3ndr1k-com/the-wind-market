import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";

// Password-gate the entire site during private beta. The cookie value is
// sha256(GATE_PASSWORD + ":" + GATE_SECRET) — non-forgeable without both
// secrets, and rotating either invalidates every existing session.
//
// When the env vars are unset (local dev without `.env.local`), the gate
// is disabled — letting `next dev` work without having to set anything.
const COOKIE_NAME = "wind_gate";

async function expectedCookieValue(password: string, secret: string): Promise<string> {
  const encoder = new TextEncoder();
  const data = encoder.encode(`${password}:${secret}`);
  const hash = await crypto.subtle.digest("SHA-256", data);
  return Array.from(new Uint8Array(hash))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

export async function middleware(request: NextRequest) {
  const password = process.env.GATE_PASSWORD ?? "";
  const secret = process.env.GATE_SECRET ?? "";

  // No gate configured → let everything through. Used in dev/preview without
  // env vars set; production must always set both.
  if (!password || !secret) return NextResponse.next();

  const { pathname } = request.nextUrl;

  // The gate page + its API must always be reachable, otherwise infinite
  // redirect loop.
  if (pathname === "/gate" || pathname.startsWith("/api/gate")) {
    return NextResponse.next();
  }

  const cookie = request.cookies.get(COOKIE_NAME)?.value;
  const expected = await expectedCookieValue(password, secret);
  if (cookie === expected) return NextResponse.next();

  // Preserve where they were headed so we can redirect back after auth.
  const url = request.nextUrl.clone();
  url.pathname = "/gate";
  url.search = `?from=${encodeURIComponent(pathname + request.nextUrl.search)}`;
  return NextResponse.redirect(url);
}

export const config = {
  matcher: [
    // Run on everything except Next.js internals and obvious static files.
    "/((?!_next/static|_next/image|favicon.ico|robots.txt|sitemap.xml|.*\\.(?:png|jpg|jpeg|svg|webp|ico|gif)$).*)",
  ],
};
