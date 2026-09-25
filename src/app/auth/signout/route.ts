import { after, NextRequest, NextResponse } from "next/server";
import {
  expireAuthCookies,
  readAccessTokenFromCookies,
  revokeRefreshTokenInBackground,
} from "@/lib/supabase/signout-cookies";

export const dynamic = "force-dynamic";

function scheduleBackground(work: () => void): void {
  try {
    after(work);
  } catch {
    // Vitest / runtimes without a Next request store still fire-and-forget.
    queueMicrotask(work);
  }
}

// Instant sign-out: expire auth cookies and 302 home without waiting on
// GoTrue. supabase.auth.signOut() POSTs /logout and can hang on the Web Lock
// (lock:sb-*-auth-token); awaiting it is what made "Log out" feel stuck.
// Remote revoke still happens, just after the redirect is sent.
export async function GET(request: NextRequest) {
  const response = NextResponse.redirect(new URL("/", request.url));
  response.headers.set("Cache-Control", "private, no-store, must-revalidate");

  const cookies = request.cookies.getAll();
  const accessToken = readAccessTokenFromCookies(cookies);
  expireAuthCookies(cookies, (name, value, options) => {
    response.cookies.set(name, value, options);
  });

  if (accessToken) {
    scheduleBackground(() => revokeRefreshTokenInBackground(accessToken));
  }

  return response;
}
