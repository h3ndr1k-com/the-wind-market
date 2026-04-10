import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";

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

export function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;

  if (isPublicRoute(pathname)) {
    return NextResponse.next();
  }

  // Phase 2: Check auth session here.
  // For now, allow all traffic (no auth system yet).
  return NextResponse.next();
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|.*\\.svg$).*)"],
};
