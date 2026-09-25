/**
 * Instant logout helpers.
 *
 * `supabase.auth.signOut()` always POSTs to GoTrue `/logout` (even with
 * `scope: 'local'`) and can also stall on the gotrue Web Lock. The sign-out
 * route must not await that: expire cookies + redirect first, then revoke
 * the refresh token in the background.
 */

export function isSupabaseAuthCookie(name: string): boolean {
  return name.startsWith("sb-") && name.includes("-auth-token");
}

export function expireAuthCookies(
  cookies: Array<{ name: string }>,
  setCookie: (name: string, value: string, options: { maxAge: number; path: string }) => void,
): void {
  for (const { name } of cookies) {
    if (isSupabaseAuthCookie(name)) {
      setCookie(name, "", { maxAge: 0, path: "/" });
    }
  }
}

function parseAccessToken(raw: string): string | null {
  const candidates = [raw];
  try {
    candidates.push(decodeURIComponent(raw));
  } catch {
    /* keep original */
  }
  for (const candidate of candidates) {
    try {
      const parsed = JSON.parse(candidate) as { access_token?: unknown };
      if (typeof parsed.access_token === "string" && parsed.access_token.length > 0) {
        return parsed.access_token;
      }
    } catch {
      /* not JSON */
    }
  }
  return null;
}

/** Reconstruct a (possibly chunked) Supabase SSR session cookie and read the JWT. */
export function readAccessTokenFromCookies(
  cookies: Array<{ name: string; value: string }>,
): string | null {
  const authCookies = cookies.filter((c) => isSupabaseAuthCookie(c.name));
  if (authCookies.length === 0) return null;

  const byName = new Map(authCookies.map((c) => [c.name, c.value]));
  const bases = new Set(authCookies.map((c) => c.name.replace(/\.\d+$/, "")));

  for (const base of bases) {
    let raw = byName.get(base) ?? "";
    if (!raw) {
      const chunks: string[] = [];
      for (let i = 0; ; i++) {
        const part = byName.get(`${base}.${i}`);
        if (part === undefined) break;
        chunks.push(part);
      }
      raw = chunks.join("");
    }
    const token = parseAccessToken(raw);
    if (token) return token;
  }
  return null;
}

export function revokeRefreshTokenInBackground(accessToken: string): void {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !anon) return;
  void fetch(`${url.replace(/\/$/, "")}/auth/v1/logout?scope=global`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      apikey: anon,
      "Content-Type": "application/json",
    },
  }).catch(() => {
    /* revoke is best-effort; cookies are already expired */
  });
}
