// Shared allow/deny lists for src/proxy.ts. Unknown document URLs must 404
// (not bounce to /login). APIs stay default-deny except the public prefixes.

export const PUBLIC_PREFIXES = [
  "/",
  "/spots",
  "/locations",
  "/community",
  "/riders",
  "/deals",
  "/destinations",
  "/blog",
  "/guides", // SEO content — listed in sitemap; was missing and loginwalled
  "/wind",
  "/flights", // Check flight details — public handoff from deals/trending cards
  "/api/wind",
  "/api/wind-ask",
  "/api/trending",
  "/api/search",
  "/api/flights",
  "/api/fx",
  "/api/community",
  "/api/alerts",
  "/api/cron",
  "/api/auth",
  "/auth",
  "/login",
  "/welcome",
  "/privacy",
  "/terms",
  "/safety",
  "/support",
  "/photo-credits",
  "/sitemap.xml",
  "/robots.txt",
] as const;

// Logged-out users must always reach these to sign in.
export const AUTH_ENTRY_PREFIXES = ["/login", "/welcome", "/auth", "/api/auth"] as const;

// Vercel Cron / m2m — no session cookie.
export const SERVICE_PREFIXES = ["/api/cron", "/api/alerts/check"] as const;

// Document routes that should 307 to /login when signed out. Anything else
// that isn't an API (unknown marketing URLs, typos, stale links) falls
// through to Next.js not-found instead of looking like a paywall.
export const GATED_PAGE_PREFIXES = [
  "/profile",
  "/favorites",
  "/alerts",
  "/messages",
] as const;

export function matchesPrefix(
  pathname: string,
  prefixes: readonly string[],
): boolean {
  return prefixes.some(
    (route) => pathname === route || pathname.startsWith(route + "/"),
  );
}

export function isPublicRoute(pathname: string): boolean {
  return matchesPrefix(pathname, PUBLIC_PREFIXES);
}

export function isAuthEntryRoute(pathname: string): boolean {
  return matchesPrefix(pathname, AUTH_ENTRY_PREFIXES);
}

export function isServiceRoute(pathname: string): boolean {
  return matchesPrefix(pathname, SERVICE_PREFIXES);
}

export function isGatedPage(pathname: string): boolean {
  return matchesPrefix(pathname, GATED_PAGE_PREFIXES);
}

/** True when an unauthenticated request should 307 to /login. */
export function shouldLoginRedirect(pathname: string): boolean {
  if (isAuthEntryRoute(pathname) || isServiceRoute(pathname)) return false;
  if (isPublicRoute(pathname)) return false;
  if (pathname.startsWith("/api/")) return true;
  return isGatedPage(pathname);
}

/** Skip the Supabase getUser() round-trip — public content or a 404. */
export function skipAuthLookup(pathname: string): boolean {
  if (pathname === "/login" || pathname === "/welcome") return false;
  if (isPublicRoute(pathname)) return true;
  if (pathname.startsWith("/api/")) return false;
  if (isGatedPage(pathname) || isAuthEntryRoute(pathname)) return false;
  return true;
}
